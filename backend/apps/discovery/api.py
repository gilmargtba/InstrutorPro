from uuid import uuid4

from django.conf import settings
from django.contrib.auth import login
from django.contrib.gis.geos import Point
from django.db import transaction
from django.db.models import Q
from django.http import FileResponse, HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Account
from apps.audit.models import AuditEvent
from apps.marketplace.analytics import (
    normalize_brazilian_whatsapp,
    record_marketplace_event,
    whatsapp_destination,
)
from apps.marketplace.capabilities import enabled
from apps.marketplace.lesson_packages import package_data, package_visibility
from apps.marketplace.models import (
    DataMode,
    DocumentRequirement,
    InstructorDocument,
    MarketplaceEvent,
)
from apps.marketplace.profile_photos import photo_status, upload_real_profile_photo
from apps.marketplace.real_documents import (
    DocumentUploadError,
    applicable_requirements,
    remove_draft_document,
    upload_available,
    upload_professional_document,
)
from apps.people.identifiers import mask_cpf
from apps.people.models import Person, RoleAssignment

from .geocoding import BRAZIL_UFS, LocationNotFound, ProviderUnavailable, get_geocoding_provider
from .map_tiles import MapTileUnavailable, fetch_map_tile
from .models import (
    InstructorProfile,
    InstructorServiceArea,
    ProfessionalVerificationRequest,
)
from .selectors import (
    published_instructor_directory,
    published_instructor_profiles,
    search_published_instructors,
)
from .services import (
    InvalidWorkflowTransition,
    WorkflowPermissionDenied,
    grant_service_location_authorization,
    submit_profile,
)
from .verification_services import (
    can_start_document_supplement,
    save_verification_draft,
    start_document_supplement,
    submit_verification_request,
)


class ProfessionalVerificationRequestInput(serializers.Serializer):
    cpf = serializers.CharField(min_length=11, max_length=14, write_only=True)


class ProfessionalDocumentInput(serializers.Serializer):
    file = serializers.FileField(write_only=True)
    requirement_id = serializers.UUIDField(required=False)
    document_type = serializers.ChoiceField(
        choices=InstructorDocument.DocumentType.choices, required=False
    )
    manual_identity_review_authorized = serializers.BooleanField(required=False, default=False)


class ProfilePhotoInput(serializers.Serializer):
    file = serializers.FileField(write_only=True)
    publication_authorized = serializers.BooleanField()


class InstructorProfilePhotoView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        return Response(photo_status(_verification_profile(request)))

    @extend_schema(request=ProfilePhotoInput, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        profile = _verification_profile(request)
        serializer = ProfilePhotoInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            upload_real_profile_photo(
                actor=request.user,
                profile=profile,
                upload=serializer.validated_data["file"],
                publication_authorized=serializer.validated_data["publication_authorized"],
                request_id=getattr(request, "request_id", None),
            )
        except DocumentUploadError as exc:
            raise serializers.ValidationError({"file": str(exc)}) from exc
        return Response(photo_status(profile), status=201)


def _verification_profile(request):
    return get_object_or_404(
        InstructorProfile.objects.select_related("person__account"),
        person__account=request.user,
        is_demo=False,
    )


def _verification_payload(profile):
    item = profile.verification_requests.order_by("-created_at").first()
    documents_enabled = upload_available()
    from .instructor_precheck import PRECHECK_MESSAGES, submission_blockers

    can_edit = (
        not item
        or item.status == ProfessionalVerificationRequest.Status.DRAFT
        or (
            item.status == ProfessionalVerificationRequest.Status.REJECTED
            and not item.previous_verified_request_id
        )
    )
    pending_submission = []
    if can_edit and not (item and item.previous_verified_request_id):
        if enabled("REAL_DOCUMENT_UPLOADS") and not documents_enabled:
            pending_submission = [
                "Envio de documentos temporariamente indisponível. "
                "Salve o rascunho e tente novamente."
            ]
        elif item and documents_enabled:
            pending_submission = [PRECHECK_MESSAGES[code] for code in submission_blockers(item)]

    return {
        "status": item.status if item else ProfessionalVerificationRequest.Status.DRAFT,
        "profile_verification_status": profile.verification_status,
        "publication_status": profile.publication_status,
        "reverification_required": bool(
            item
            and item.status == ProfessionalVerificationRequest.Status.VERIFIED
            and profile.verification_status == InstructorProfile.VerificationStatus.PENDING
            and profile.verification_history.order_by("-created_at")
            .values_list("provider", flat=True)
            .first()
            == "OWNER_EDIT"
        ),
        "cpf_masked": mask_cpf(profile.person.cpf_last2),
        "submitted_at": item.submitted_at if item else None,
        "review_started_at": item.review_started_at if item else None,
        "decided_at": item.decided_at if item else None,
        "message": item.public_message if item else "",
        "precheck_status": item.precheck_status if item else "NOT_STARTED",
        "precheck_issues": [
            PRECHECK_MESSAGES[code]
            for code in (item.precheck_issues if item else [])
            if code in PRECHECK_MESSAGES
        ],
        "can_edit": can_edit,
        "submission_blockers": pending_submission,
        "is_supplement": bool(item and item.previous_verified_request_id),
        "can_start_supplement": can_start_document_supplement(profile, item),
        "documents_enabled": documents_enabled,
        "document_upload_available": documents_enabled,
        "visual_review_available": (
            documents_enabled and settings.REAL_VISUAL_IDENTITY_REVIEW_ENABLED
        ),
        "document_types": [
            {"value": value, "label": label}
            for value, label in InstructorDocument.DocumentType.choices
            if value != InstructorDocument.DocumentType.SELFIE_WITH_CNH
        ]
        if documents_enabled
        else [],
        "requirements": [
            {"id": str(row.id), "label": row.label, "required": row.required}
            for row in applicable_requirements(profile)
        ]
        if documents_enabled
        else [],
        "documents": [
            {
                "id": str(row.id),
                "requirement_id": str(row.requirement_id) if row.requirement_id else None,
                "document_type": row.document_type,
                "label": row.document_label,
                "original_name": row.original_name,
                "uploaded_at": row.uploaded_at,
                "scan_status": row.scan_status,
                "status": row.status,
            }
            for row in item.documents.filter(data_mode=DataMode.REAL).select_related("requirement")
        ]
        if documents_enabled and item
        else [],
    }


class ProfessionalVerificationRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile = _verification_profile(request)
        if not enabled("REAL_PROFESSIONAL_VERIFICATION"):
            return Response({"detail": "Verificação profissional indisponível."}, status=403)
        return Response(_verification_payload(profile))

    def patch(self, request):
        serializer = ProfessionalVerificationRequestInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        profile = _verification_profile(request)
        try:
            save_verification_draft(
                actor=request.user,
                profile=profile,
                cpf=serializer.validated_data["cpf"],
                request_id=getattr(request, "request_id", None),
            )
        except WorkflowPermissionDenied as exc:
            raise PermissionDenied(str(exc)) from exc
        except (ValueError, InvalidWorkflowTransition) as exc:
            raise serializers.ValidationError({"cpf": str(exc)}) from exc
        profile.refresh_from_db()
        return Response(_verification_payload(profile))


class ProfessionalVerificationSubmitView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        profile = _verification_profile(request)
        try:
            item, created = submit_verification_request(
                actor=request.user,
                profile=profile,
                request_id=getattr(request, "request_id", None),
            )
        except WorkflowPermissionDenied as exc:
            raise PermissionDenied(str(exc)) from exc
        except InvalidWorkflowTransition as exc:
            raise serializers.ValidationError({"detail": str(exc)}) from exc
        profile.refresh_from_db()
        return Response(_verification_payload(profile), status=201 if created else 200)


class ProfessionalVerificationSupplementView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        profile = _verification_profile(request)
        try:
            _, created = start_document_supplement(
                actor=request.user,
                profile=profile,
                request_id=getattr(request, "request_id", None),
            )
        except WorkflowPermissionDenied as exc:
            raise PermissionDenied(str(exc)) from exc
        except InvalidWorkflowTransition as exc:
            raise serializers.ValidationError({"detail": str(exc)}) from exc
        return Response(_verification_payload(profile), status=201 if created else 200)


class ProfessionalVerificationDocumentView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(request=ProfessionalDocumentInput, responses={201: OpenApiTypes.OBJECT})
    def post(self, request):
        profile = _verification_profile(request)
        if not upload_available():
            raise PermissionDenied("Envio de documentos indisponível.")
        item = (
            profile.verification_requests.filter(
                status=ProfessionalVerificationRequest.Status.DRAFT
            )
            .order_by("-created_at")
            .first()
        )
        if item is None:
            raise serializers.ValidationError({"detail": "Salve o CPF antes de enviar documentos."})
        serializer = ProfessionalDocumentInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        requirement = None
        if data.get("requirement_id"):
            try:
                requirement = DocumentRequirement.objects.get(pk=data["requirement_id"])
            except (DocumentRequirement.DoesNotExist, ValueError, TypeError):
                raise serializers.ValidationError(
                    {"requirement_id": "Requisito inválido."}
                ) from None
        upload = data["file"]
        try:
            upload_professional_document(
                actor=request.user,
                verification_request=item,
                requirement=requirement,
                document_type=data.get("document_type", ""),
                manual_identity_review_authorized=data["manual_identity_review_authorized"],
                upload=upload,
                request_id=getattr(request, "request_id", None),
            )
        except DocumentUploadError as exc:
            raise serializers.ValidationError({"file": str(exc)}) from exc
        return Response(_verification_payload(profile), status=201)


class ProfessionalVerificationDocumentRemoveView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(responses={204: None})
    def delete(self, request, pk):
        profile = _verification_profile(request)
        document = get_object_or_404(
            InstructorDocument,
            pk=pk,
            instructor=profile,
            data_mode=DataMode.REAL,
        )
        try:
            remove_draft_document(
                actor=request.user,
                document=document,
                request_id=getattr(request, "request_id", None),
            )
        except DocumentUploadError as exc:
            raise serializers.ValidationError({"detail": str(exc)}) from exc
        return Response(status=204)


class SearchParameters(serializers.Serializer):
    latitude = serializers.FloatField(min_value=-90, max_value=90)
    longitude = serializers.FloatField(min_value=-180, max_value=180)
    uf = serializers.ChoiceField(choices=sorted(BRAZIL_UFS), required=False)
    city = serializers.CharField(max_length=100, required=False, allow_blank=False)
    radius_km = serializers.IntegerField(min_value=1, max_value=5000, required=False)
    category = serializers.ChoiceField(choices=["A", "B", "C", "D", "E"], required=False)
    transmission = serializers.ChoiceField(choices=["MANUAL", "AUTOMATIC"], required=False)
    vehicle_available = serializers.BooleanField(required=False)
    max_price = serializers.DecimalField(
        max_digits=8, decimal_places=2, min_value=1, required=False
    )
    ordering = serializers.ChoiceField(choices=["distance", "price"], default="distance")
    focus_id = serializers.UUIDField(required=False)


class InstructorResult(serializers.Serializer):
    id = serializers.UUIDField()
    display_name = serializers.CharField()
    latitude = serializers.FloatField()
    longitude = serializers.FloatField()
    distance_km = serializers.FloatField()
    categories = serializers.ListField(child=serializers.CharField())
    offer_category = serializers.CharField()
    transmission = serializers.CharField()
    vehicle_available = serializers.BooleanField()
    price_amount = serializers.DecimalField(max_digits=8, decimal_places=2)
    price_from = serializers.BooleanField()
    duration_minutes = serializers.IntegerField()
    vehicle = serializers.DictField(allow_null=True)
    availability_summary = serializers.CharField()
    demo = serializers.BooleanField()
    profile_photo_url = serializers.CharField(allow_null=True)
    verified_claims = serializers.ListField(child=serializers.CharField())
    city = serializers.CharField()
    uf = serializers.CharField()


class InstructorSearchResponse(serializers.Serializer):
    count = serializers.IntegerField()
    results = InstructorResult(many=True)


class PublicInstructorProfileResponse(serializers.Serializer):
    id = serializers.UUIDField()
    display_name = serializers.CharField()
    bio = serializers.CharField()
    categories = serializers.ListField(child=serializers.CharField())
    transmission_options = serializers.ListField(child=serializers.CharField())
    vehicle_available = serializers.BooleanField()
    service_area = serializers.DictField()
    availability_summary = serializers.CharField()
    profile_photo_url = serializers.CharField(allow_null=True)
    verified_claims = serializers.ListField(child=serializers.CharField())
    synthetic = serializers.BooleanField()
    price_amount = serializers.DecimalField(max_digits=8, decimal_places=2)
    offer_category = serializers.CharField()
    price_from = serializers.BooleanField()
    duration_minutes = serializers.IntegerField()
    vehicle = serializers.DictField(allow_null=True)
    lesson_options = serializers.ListField(child=serializers.DictField())
    lesson_packages = serializers.ListField(child=serializers.DictField())


class WhatsAppContactResponse(serializers.Serializer):
    destination_url = serializers.URLField()
    unique_contact = serializers.BooleanField()


class InstructorStateSummary(serializers.Serializer):
    uf = serializers.CharField()
    count = serializers.IntegerField()
    search_location = serializers.CharField()
    cities = serializers.ListField(child=serializers.DictField())


class GeocodingResponse(serializers.Serializer):
    results = serializers.ListField(child=serializers.DictField())
    provider = serializers.CharField()


class MapTileView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, zoom, x, y):
        try:
            body, content_type = fetch_map_tile(zoom=zoom, x=x, y=y)
        except ValueError:
            return Response({"detail": "Invalid tile coordinates."}, status=400)
        except MapTileUnavailable:
            return Response({"detail": "Map tile provider unavailable."}, status=502)
        response = HttpResponse(body, content_type=content_type)
        response["Cache-Control"] = "public, max-age=3600"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class BrowserMapConfigView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(responses={200: OpenApiTypes.OBJECT})
    def get(self, request):
        # Browser keys are public by design. Enable only after restricting this key
        # to the Maps JavaScript API and the approved HTTPS referrers in Google Cloud.
        enabled = all(
            (
                settings.GOOGLE_MAPS_BROWSER_ENABLED,
                settings.GOOGLE_MAPS_BROWSER_API_KEY,
                settings.GOOGLE_MAPS_BROWSER_MAP_ID,
            )
        )
        payload = {"provider": "google" if enabled else "maptiler"}
        if enabled:
            payload.update(
                {
                    "api_key": settings.GOOGLE_MAPS_BROWSER_API_KEY,
                    "map_id": settings.GOOGLE_MAPS_BROWSER_MAP_ID,
                }
            )
        response = Response(payload)
        response["Cache-Control"] = "no-store"
        return response


class InstructorSearchView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        parameters=[
            OpenApiParameter(name, str, required=name in {"latitude", "longitude"})
            for name in [
                "latitude",
                "longitude",
                "uf",
                "city",
                "radius_km",
                "category",
                "transmission",
                "vehicle_available",
                "max_price",
                "ordering",
                "focus_id",
                "source",
            ]
        ],
        responses=InstructorSearchResponse,
    )
    def get(self, request):
        params = SearchParameters(data=request.query_params.dict())
        params.is_valid(raise_exception=True)
        rows = search_published_instructors(**params.validated_data)
        results = [
            {
                "id": str(row.id),
                "display_name": row.display_name,
                "latitude": round(row.service_area.public_service_location.y, 5),
                "longitude": round(row.service_area.public_service_location.x, 5),
                "distance_km": round(row.distance.km, 1),
                "categories": row.categories,
                "transmission": row.transmission_options[0],
                "vehicle_available": row.vehicle_available,
                **self._commercial_summary(row, params.validated_data.get("category")),
                "availability_summary": row.availability_summary,
                "demo": row.is_demo,
                "city": row.service_area.city,
                "uf": row.service_area.uf,
                "profile_photo_url": self._photo_url(row),
                "verified_claims": self._verified_claims(row),
            }
            for row in rows
        ]
        city = results[0]["city"] if results else request.query_params.get("city", "")
        uf = results[0]["uf"] if results else request.query_params.get("uf", "")
        record_marketplace_event(
            request=request,
            event_type=MarketplaceEvent.Type.SEARCH_PERFORMED,
            source=request.query_params.get("source", "manual"),
            category=params.validated_data.get("category", ""),
            city=city,
            uf=uf,
        )
        for row in rows:
            record_marketplace_event(
                request=request,
                event_type=MarketplaceEvent.Type.SEARCH_RESULT_IMPRESSION,
                instructor=row,
                source=request.query_params.get("source", "manual"),
                category=params.validated_data.get("category", ""),
                city=row.service_area.city,
                uf=row.service_area.uf,
            )
        return Response({"count": len(results), "results": results})

    @staticmethod
    def _commercial_summary(row, category=None):
        expected_mode = DataMode.SYNTHETIC if row.is_demo else DataMode.REAL
        offers = [
            offer
            for offer in row.offers.all()
            if offer.is_active
            and offer.data_mode == expected_mode
            and offer.category in row.categories
            and (category is None or offer.category == category)
        ]
        offer = min(offers, key=lambda item: item.price_amount)
        vehicle = getattr(row, "vehicle", None)
        return {
            "price_amount": offer.price_amount,
            "offer_category": offer.category,
            "price_from": len(offers) > 1,
            "duration_minutes": offer.duration_minutes,
            "vehicle": (
                {
                    "make": vehicle.make,
                    "model": vehicle.model,
                    "year": vehicle.year,
                    "transmission": vehicle.transmission,
                }
                if vehicle
                else None
            ),
        }

    @staticmethod
    def _photo_url(row):
        expected_mode = DataMode.SYNTHETIC if row.is_demo else DataMode.REAL
        photo = max(
            (
                candidate
                for candidate in row.profile_photos.all()
                if candidate.status == "APPROVED"
                and candidate.publication_authorized_at is not None
                and candidate.data_mode == expected_mode
            ),
            key=lambda candidate: candidate.uploaded_at,
            default=None,
        )
        return f"/api/v1/instructors/profile-photos/{photo.id}/" if photo else None

    @staticmethod
    def _verified_claims(row):
        from apps.marketplace.models import DocumentRequirement, InstructorDocument

        claims = []
        approved = row.documents.filter(
            status=InstructorDocument.Status.APPROVED,
            scan_status=InstructorDocument.ScanStatus.CLEAN,
        ).filter(Q(valid_until__isnull=True) | Q(valid_until__gte=timezone.localdate()))
        approved = approved.select_related("requirement")
        types = {
            document.requirement.document_type for document in approved if document.requirement_id
        }
        if DocumentRequirement.DocumentType.INSTRUCTOR_AUTHORIZATION in types:
            claims.append("CREDENTIAL_VERIFIED")
        if DocumentRequirement.DocumentType.INSTRUCTOR_COURSE in types:
            claims.append("COURSE_VERIFIED")
        if DocumentRequirement.DocumentType.VEHICLE_EVIDENCE in types:
            claims.append("VEHICLE_VERIFIED")
        return claims


class PublicProfilePhotoView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, pk):
        from apps.marketplace.models import ProfilePhoto

        eligibility = (
            {"instructor__publication_status": "APPROVED"}
            if settings.SYNTHETIC_MARKETPLACE_ENABLED
            else {"instructor_id__in": published_instructor_profiles().values("pk")}
        )
        photo = get_object_or_404(
            ProfilePhoto,
            pk=pk,
            status=ProfilePhoto.Status.APPROVED,
            publication_authorized_at__isnull=False,
            data_mode=(
                DataMode.SYNTHETIC if settings.SYNTHETIC_MARKETPLACE_ENABLED else DataMode.REAL
            ),
            **eligibility,
        )
        response = FileResponse(photo.file.open("rb"), content_type=photo.mime_type)
        response["Cache-Control"] = "public, max-age=300"
        response["X-Content-Type-Options"] = "nosniff"
        return response


class PublicInstructorProfileView(InstructorSearchView):
    authentication_classes = []

    @extend_schema(responses=PublicInstructorProfileResponse)
    def get(self, request, pk):
        category = request.query_params.get("category")
        if category is not None:
            category_input = serializers.ChoiceField(choices=["A", "B", "C", "D", "E"])
            category = category_input.run_validation(category)
        offer_filters = {
            "offers__is_active": True,
            "offers__data_mode": (
                DataMode.SYNTHETIC if settings.SYNTHETIC_MARKETPLACE_ENABLED else DataMode.REAL
            ),
        }
        if category:
            offer_filters["offers__category"] = category
        queryset = published_instructor_profiles().filter(**offer_filters)
        if category:
            queryset = queryset.filter(categories__contains=[category])
        row = get_object_or_404(
            queryset.select_related("service_area", "vehicle")
            .prefetch_related("offers", "profile_photos", "documents__requirement")
            .distinct(),
            pk=pk,
        )
        commercial_summary = self._commercial_summary(row, category)
        mode = DataMode.SYNTHETIC if row.is_demo else DataMode.REAL
        lesson_options = {}
        for offer in sorted(row.offers.all(), key=lambda item: (item.category, item.price_amount)):
            if offer.is_active and offer.data_mode == mode and offer.category in row.categories:
                lesson_options.setdefault(
                    offer.category,
                    {
                        "category": offer.category,
                        "price_amount": offer.price_amount,
                        "duration_minutes": offer.duration_minutes,
                    },
                )
        _, _, _, visible_packages = package_visibility(row)
        public_packages = [
            package_data(
                package,
                categories=[
                    category for category in package.categories if category in lesson_options
                ],
            )
            for package in visible_packages
            if any(category in lesson_options for category in package.categories)
        ]
        record_marketplace_event(
            request=request,
            event_type=MarketplaceEvent.Type.INSTRUCTOR_PROFILE_VIEWED,
            instructor=row,
            source=request.query_params.get("source", "profile"),
            category=commercial_summary["offer_category"],
            city=row.service_area.city,
            uf=row.service_area.uf,
        )
        return Response(
            {
                "id": row.id,
                "display_name": row.display_name,
                "bio": row.bio,
                "categories": row.categories,
                "transmission_options": row.transmission_options,
                "vehicle_available": row.vehicle_available,
                "service_area": {
                    "city": row.service_area.city,
                    "uf": row.service_area.uf,
                    "radius_km": row.service_area.radius_km,
                },
                "availability_summary": row.availability_summary,
                "profile_photo_url": self._photo_url(row),
                "verified_claims": self._verified_claims(row),
                "synthetic": row.is_demo,
                "lesson_options": list(lesson_options.values()),
                "lesson_packages": public_packages,
                **commercial_summary,
            }
        )


class WhatsAppContactView(APIView):
    permission_classes = [AllowAny]

    class Input(serializers.Serializer):
        category = serializers.ChoiceField(choices=["A", "B", "C", "D", "E"], default="B")
        source = serializers.CharField(max_length=40, default="profile")

    @extend_schema(request=Input, responses=WhatsAppContactResponse)
    def post(self, request, pk):
        serializer = self.Input(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = get_object_or_404(
            published_instructor_profiles().select_related("service_area", "contact_channel"),
            pk=pk,
            contact_channel__is_active=True,
            contact_channel__data_mode=(
                DataMode.SYNTHETIC if settings.SYNTHETIC_MARKETPLACE_ENABLED else DataMode.REAL
            ),
        )
        if not row.is_demo and not enabled("REAL_WHATSAPP_CONTACT"):
            raise PermissionDenied("Contato real por WhatsApp não está autorizado.")
        category = serializer.validated_data["category"]
        expected_mode = DataMode.SYNTHETIC if row.is_demo else DataMode.REAL
        if (
            category not in row.categories
            or not row.offers.filter(
                category=category, is_active=True, data_mode=expected_mode
            ).exists()
        ):
            raise serializers.ValidationError(
                {"category": "Categoria sem oferta ativa publicada para este instrutor."}
            )
        _, unique = record_marketplace_event(
            request=request,
            event_type=MarketplaceEvent.Type.WHATSAPP_CONTACT_CLICKED,
            instructor=row,
            source=serializer.validated_data["source"],
            category=category,
            city=row.service_area.city,
            uf=row.service_area.uf,
        )
        return Response(
            {
                "destination_url": whatsapp_destination(instructor=row, category=category),
                "unique_contact": unique,
            }
        )


class InstructorStateSummaryView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses=InstructorStateSummary(many=True))
    def get(self, request):
        cities_by_uf = {}
        for row in published_instructor_directory():
            area = row.service_area
            cities = cities_by_uf.setdefault(area.uf, {})
            city = cities.setdefault(area.city, {"name": area.city, "count": 0, "instructors": []})
            city["count"] += 1
            city["instructors"].append(
                {
                    "id": str(row.id),
                    "display_name": row.display_name,
                    "latitude": round(area.public_service_location.y, 5),
                    "longitude": round(area.public_service_location.x, 5),
                    "categories": sorted(
                        {
                            offer.category
                            for offer in row.offers.all()
                            if offer.is_active
                            and offer.category in row.categories
                            and offer.data_mode
                            == (DataMode.SYNTHETIC if row.is_demo else DataMode.REAL)
                        }
                    ),
                    "profile_photo_url": InstructorSearchView._photo_url(row),
                    **InstructorSearchView._commercial_summary(row),
                }
            )
        results = []
        for uf, grouped in sorted(cities_by_uf.items()):
            cities = [grouped[name] for name in sorted(grouped)]
            results.append(
                {
                    "uf": uf,
                    "count": sum(city["count"] for city in cities),
                    "search_location": cities[0]["name"],
                    "cities": cities,
                }
            )
        return Response({"states": results})


class GeocodingView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        parameters=[OpenApiParameter("q", str, required=True)], responses=GeocodingResponse
    )
    def get(self, request):
        query = request.query_params.get("q", "").strip()
        if not query:
            return Response(
                {"code": "invalid_query", "detail": "Informe cidade, bairro ou CEP."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            provider = get_geocoding_provider()
            results = provider.geocode(
                query, limit=min(int(request.query_params.get("limit", 5)), 10)
            )
        except LocationNotFound:
            return Response(
                {
                    "code": "location_not_found",
                    "detail": "Localidade brasileira não encontrada.",
                },
                status=status.HTTP_404_NOT_FOUND,
            )
        except (ProviderUnavailable, ValueError):
            return Response(
                {
                    "code": "provider_unavailable",
                    "detail": "A busca de localidades está temporariamente indisponível.",
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        return Response(
            {"results": [result.public_dict() for result in results], "provider": provider.code}
        )


class DemoOnboardingInput(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=10)
    prerequisite_accepted = serializers.BooleanField()
    display_name = serializers.CharField(max_length=80)
    city = serializers.CharField(max_length=100)
    uf = serializers.ChoiceField(choices=["RS", "SC", "SP", "RJ", "ES"])
    category = serializers.ChoiceField(choices=["B"])
    vehicle_available = serializers.BooleanField()
    vehicle_make = serializers.CharField(max_length=60, required=False, allow_blank=True)
    vehicle_model = serializers.CharField(max_length=60, required=False, allow_blank=True)
    vehicle_year = serializers.IntegerField(min_value=1990, max_value=2030, required=False)
    vehicle_transmission = serializers.ChoiceField(choices=["MANUAL", "AUTOMATIC"], required=False)
    transmissions = serializers.ListField(
        child=serializers.ChoiceField(choices=["MANUAL", "AUTOMATIC"]), min_length=1
    )
    radius_km = serializers.ChoiceField(choices=[5, 10, 20, 50])
    latitude = serializers.FloatField(min_value=-34, max_value=-19)
    longitude = serializers.FloatField(min_value=-52, max_value=-39)
    location_authorized = serializers.BooleanField()
    credential_type = serializers.ChoiceField(choices=["CREDENCIAL_DEMO"])
    credential_uf = serializers.ChoiceField(choices=["RS", "SC", "SP", "RJ", "ES"])
    credential_validity = serializers.CharField(max_length=30)
    credential_identifier = serializers.CharField(max_length=80, required=False, allow_blank=True)
    credential_issued_at = serializers.DateField(required=False, allow_null=True)
    credential_valid_until = serializers.DateField(required=False, allow_null=True)
    synthetic_data_confirmed = serializers.BooleanField()
    photo_publication_authorized = serializers.BooleanField(default=False)
    photo_notice_version = serializers.CharField(max_length=80, required=False, allow_blank=True)
    profile_photo = serializers.FileField(required=False, write_only=True)
    credential_file = serializers.FileField(required=False, write_only=True)
    course_file = serializers.FileField(required=False, write_only=True)
    vehicle_file = serializers.FileField(required=False, write_only=True)

    def validate(self, attrs):
        if not settings.SYNTHETIC_MARKETPLACE_ENABLED:
            raise serializers.ValidationError("Synthetic marketplace is disabled")
        if not attrs["email"].endswith("@example.invalid"):
            raise serializers.ValidationError(
                {"email": "Use uma identidade sintética terminada em @example.invalid."}
            )
        if not attrs["prerequisite_accepted"]:
            raise serializers.ValidationError(
                {"prerequisite_accepted": "O aceite do pré-requisito é obrigatório."}
            )
        if attrs["vehicle_available"] and not all(
            attrs.get(field)
            for field in ("vehicle_make", "vehicle_model", "vehicle_year", "vehicle_transmission")
        ):
            raise serializers.ValidationError(
                {"vehicle_available": "Preencha os dados sintéticos do veículo."}
            )
        if not attrs["location_authorized"]:
            raise serializers.ValidationError(
                {
                    "location_authorized": (
                        "A autorização explícita é obrigatória para esta demonstração."
                    )
                }
            )
        if not attrs["synthetic_data_confirmed"]:
            raise serializers.ValidationError(
                {"synthetic_data_confirmed": "Confirme que todos os dados são sintéticos."}
            )
        if attrs["credential_uf"] != attrs["uf"]:
            raise serializers.ValidationError(
                {"credential_uf": "Na DEMO, a UF da credencial deve coincidir com a área."}
            )
        if attrs.get("profile_photo") and not attrs["photo_publication_authorized"]:
            raise serializers.ValidationError(
                {"photo_publication_authorized": "A autorização separada da foto é obrigatória."}
            )
        return attrs


class DemoInstructorOnboardingView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @transaction.atomic
    def post(self, request):
        serializer = DemoOnboardingInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        token = uuid4().hex
        account = Account.objects.create_user(
            username=f"instructor_{token}",
            email=data["email"].lower(),
            password=data["password"],
        )
        person = Person.objects.create(account=account)
        RoleAssignment.objects.create(
            person=person,
            role="INSTRUCTOR",
            granted_by=account,
            grant_reason="SYNTHETIC_DEMO_ONBOARDING",
        )
        clean_name = data["display_name"].strip()
        if not clean_name.lower().endswith(" demo"):
            clean_name += " Demo"
        profile = InstructorProfile.objects.create(
            person=person,
            display_name=clean_name,
            bio="Perfil criado exclusivamente no onboarding sintético CODEX 02E.",
            categories=[data["category"]],
            transmission_options=list(dict.fromkeys(data["transmissions"])),
            vehicle_available=data["vehicle_available"],
            service_radius_km=data["radius_km"],
            is_demo=True,
        )
        from apps.marketplace.documents import (
            upload_synthetic_document,
            upload_synthetic_profile_photo,
        )
        from apps.marketplace.models import (
            DataMode,
            DocumentRequirement,
            InstructorPrerequisiteAcceptance,
            InstructorVehicle,
        )

        InstructorPrerequisiteAcceptance.objects.create(
            instructor=profile,
            policy_version="M1-SYNTHETIC-PREREQUISITE-1",
            data_mode=DataMode.SYNTHETIC,
        )
        vehicle = None
        if data["vehicle_available"]:
            vehicle = InstructorVehicle.objects.create(
                instructor=profile,
                category=data["category"],
                make=data["vehicle_make"],
                model=data["vehicle_model"],
                year=data["vehicle_year"],
                transmission=data["vehicle_transmission"],
                data_mode=DataMode.SYNTHETIC,
            )
        area = InstructorServiceArea.objects.create(
            profile=profile,
            city=data["city"],
            uf=data["uf"],
            public_service_location=Point(data["longitude"], data["latitude"], srid=4326),
            private_location=None,
            radius_km=data["radius_km"],
            location_authorized=False,
        )
        grant_service_location_authorization(
            actor=account,
            service_area=area,
            purpose="SYNTHETIC_MARKETPLACE_DISCOVERY",
            policy_version="DEMO-ONBOARDING-1",
            reason="DEMO_EXPLICIT_LOCATION_CONSENT",
            request_id=request.headers.get("X-Request-ID"),
        )
        uploads = (
            ("credential_file", DocumentRequirement.DocumentType.INSTRUCTOR_AUTHORIZATION, None),
            ("course_file", DocumentRequirement.DocumentType.INSTRUCTOR_COURSE, None),
            ("vehicle_file", DocumentRequirement.DocumentType.VEHICLE_EVIDENCE, vehicle),
        )
        document_ids = []
        for field, document_type, related_vehicle in uploads:
            upload = data.get(field)
            if not upload:
                continue
            requirement, _ = DocumentRequirement.objects.get_or_create(
                uf=data["uf"],
                category=data["category"],
                provider_type="INSTRUCTOR",
                rule_version="M1-SYNTHETIC-DOSSIER-1",
                document_type=document_type,
                defaults={
                    "label": DocumentRequirement.DocumentType(document_type).label,
                    "required": False,
                    "requires_validity": False,
                    "active_from": timezone.localdate(),
                },
            )
            document = upload_synthetic_document(
                actor=account,
                instructor=profile,
                requirement=requirement,
                upload=upload,
                vehicle=related_vehicle,
                credential_uf=data["credential_uf"] if field == "credential_file" else data["uf"],
                private_identifier=(
                    data.get("credential_identifier", "") if field == "credential_file" else ""
                ),
                issued_at=data.get("credential_issued_at") if field == "credential_file" else None,
                valid_until=(
                    data.get("credential_valid_until") if field == "credential_file" else None
                ),
            )
            document_ids.append(str(document.id))
        photo_id = None
        if data.get("profile_photo"):
            photo = upload_synthetic_profile_photo(
                actor=account,
                instructor=profile,
                upload=data["profile_photo"],
                publication_authorized=data["photo_publication_authorized"],
                notice_version=data.get("photo_notice_version", ""),
            )
            photo_id = str(photo.id)
        submit_profile(
            actor=account, profile=profile, request_id=request.headers.get("X-Request-ID")
        )
        AuditEvent.objects.create(
            actor=account,
            action="discovery.demo_onboarding_completed",
            target_type="discovery.InstructorProfile",
            target_id=profile.id,
            reason_code="SYNTHETIC_DEMO_ONBOARDING",
            metadata={
                "credential": "synthetic_fixture",
                "synthetic": True,
                "document_ids": document_ids,
                "profile_photo_id": photo_id,
            },
        )
        return Response(
            {
                "id": str(profile.id),
                "display_name": profile.display_name,
                "profile_status": "SUBMITTED",
                "email": account.email,
                "message": "Perfil enviado para análise",
                "timeline": [
                    "Cadastro preenchido",
                    "Enviado para análise",
                    "Verificação",
                    "Aprovação",
                    "Publicação",
                ],
            },
            status=status.HTTP_201_CREATED,
        )


class OnboardingDraftInput(serializers.Serializer):
    step = serializers.IntegerField(min_value=1, max_value=7)
    email = serializers.EmailField(required=False)
    password = serializers.CharField(write_only=True, min_length=10, required=False)
    prerequisite_accepted = serializers.BooleanField(required=False)
    display_name = serializers.CharField(max_length=80, required=False)
    category = serializers.ChoiceField(choices=["B"], required=False)
    transmissions = serializers.ListField(
        child=serializers.ChoiceField(choices=["MANUAL", "AUTOMATIC"]), required=False
    )
    vehicle_available = serializers.BooleanField(required=False)
    vehicle_make = serializers.CharField(max_length=60, required=False, allow_blank=True)
    vehicle_model = serializers.CharField(max_length=60, required=False, allow_blank=True)
    vehicle_year = serializers.IntegerField(min_value=1990, max_value=2030, required=False)
    vehicle_transmission = serializers.ChoiceField(choices=["MANUAL", "AUTOMATIC"], required=False)
    city = serializers.CharField(max_length=100, required=False)
    uf = serializers.ChoiceField(choices=["RS", "SC", "SP", "RJ", "ES"], required=False)
    region = serializers.CharField(max_length=100, required=False, allow_blank=True)
    radius_km = serializers.ChoiceField(choices=[5, 10, 20, 50], required=False)
    latitude = serializers.FloatField(min_value=-34, max_value=-19, required=False)
    longitude = serializers.FloatField(min_value=-52, max_value=-39, required=False)
    location_authorized = serializers.BooleanField(required=False)
    credential_identifier = serializers.CharField(max_length=80, required=False, allow_blank=True)
    credential_issued_at = serializers.DateField(required=False, allow_null=True)
    credential_valid_until = serializers.DateField(required=False, allow_null=True)
    photo_publication_authorized = serializers.BooleanField(required=False)
    photo_notice_version = serializers.CharField(max_length=80, required=False, allow_blank=True)
    profile_photo = serializers.FileField(required=False, write_only=True)
    credential_file = serializers.FileField(required=False, write_only=True)
    course_file = serializers.FileField(required=False, write_only=True)
    vehicle_file = serializers.FileField(required=False, write_only=True)
    price_amount = serializers.DecimalField(
        max_digits=8, decimal_places=2, min_value=1, required=False
    )
    duration_minutes = serializers.IntegerField(min_value=30, max_value=240, required=False)
    whatsapp = serializers.CharField(max_length=30, required=False)

    def validate_whatsapp(self, value):
        try:
            return normalize_brazilian_whatsapp(value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc


class DemoInstructorOnboardingDraftView(APIView):
    """Persist each onboarding step into existing domain entities in DEV/TEST only."""

    def get_permissions(self):
        return [IsAuthenticated()] if self.request.method == "GET" else [AllowAny()]

    def _profile(self, request):
        person = getattr(request.user, "person", None)
        return getattr(person, "instructor_profile", None) if person else None

    def get(self, request):
        profile = self._profile(request)
        if not profile or not profile.is_demo:
            return Response({"detail": "Cadastro não encontrado."}, status=404)
        return Response(self._payload(profile))

    @transaction.atomic
    def post(self, request):
        if not settings.SYNTHETIC_MARKETPLACE_ENABLED:
            return Response({"detail": "Synthetic marketplace is disabled"}, status=403)
        serializer = OnboardingDraftInput(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        profile = self._profile(request) if request.user.is_authenticated else None
        if profile is None:
            profile = self._create_identity(request, data)
        self._save_step(request, profile, data)
        return Response(self._payload(profile))

    def _create_identity(self, request, data):
        required = ["email", "password", "display_name", "prerequisite_accepted"]
        if any(not data.get(field) for field in required):
            raise serializers.ValidationError({"detail": "Complete os dados da primeira etapa."})
        email = data["email"].lower()
        if not email.endswith("@example.invalid"):
            raise serializers.ValidationError(
                {"email": "Use identidade DEV/TEST @example.invalid."}
            )
        if Account.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError({"email": "Já existe uma conta com este e-mail."})
        account = Account.objects.create_user(
            username=f"instructor_{uuid4().hex}", email=email, password=data["password"]
        )
        person = Person.objects.create(account=account)
        RoleAssignment.objects.create(
            person=person,
            role=RoleAssignment.Role.INSTRUCTOR,
            granted_by=account,
            grant_reason="SYNTHETIC_ONBOARDING_DRAFT",
        )
        profile = InstructorProfile.objects.create(
            person=person,
            display_name=data["display_name"].strip(),
            categories=["B"],
            transmission_options=["MANUAL"],
            vehicle_available=False,
            is_demo=True,
        )
        from apps.marketplace.models import (
            DataMode,
            InstructorOnboardingDraft,
            InstructorPrerequisiteAcceptance,
        )

        InstructorPrerequisiteAcceptance.objects.create(
            instructor=profile,
            policy_version="M1-SYNTHETIC-PREREQUISITE-1",
            data_mode=DataMode.SYNTHETIC,
        )
        InstructorOnboardingDraft.objects.create(instructor=profile, data_mode=DataMode.SYNTHETIC)
        login(request, account, backend="django.contrib.auth.backends.ModelBackend")
        AuditEvent.objects.create(
            actor=account,
            action="discovery.synthetic_onboarding.started",
            target_type="discovery.InstructorProfile",
            target_id=profile.id,
        )
        return profile

    def _save_step(self, request, profile, data):
        from apps.marketplace.documents import (
            upload_synthetic_document,
            upload_synthetic_profile_photo,
        )
        from apps.marketplace.models import (
            DataMode,
            DocumentRequirement,
            InstructorContactChannel,
            InstructorOffer,
            InstructorVehicle,
        )

        draft = profile.onboarding_draft
        step = data["step"]
        if data.get("display_name"):
            profile.display_name = data["display_name"].strip()
        if data.get("category"):
            profile.categories = [data["category"]]
        if data.get("transmissions"):
            profile.transmission_options = list(dict.fromkeys(data["transmissions"]))
        if "vehicle_available" in data:
            profile.vehicle_available = data["vehicle_available"]
        if data.get("radius_km"):
            profile.service_radius_km = data["radius_km"]
        profile.save()
        if data.get("price_amount") and data.get("duration_minutes"):
            InstructorOffer.objects.update_or_create(
                instructor=profile,
                category=data.get("category", profile.categories[0]),
                price_type=InstructorOffer.PriceType.LESSON,
                defaults={
                    "price_amount": data["price_amount"],
                    "currency": "BRL",
                    "duration_minutes": data["duration_minutes"],
                    "is_active": True,
                    "data_mode": DataMode.SYNTHETIC,
                },
            )
        if data.get("whatsapp"):
            InstructorContactChannel.objects.update_or_create(
                instructor=profile,
                defaults={
                    "whatsapp_e164": data["whatsapp"],
                    "is_active": True,
                    "data_mode": DataMode.SYNTHETIC,
                },
            )
        vehicle = getattr(profile, "vehicle", None)
        if step >= 4 and data.get("vehicle_available"):
            vehicle, _ = InstructorVehicle.objects.update_or_create(
                instructor=profile,
                defaults={
                    "category": data.get("category", "B"),
                    "make": data.get("vehicle_make", ""),
                    "model": data.get("vehicle_model", ""),
                    "year": data.get("vehicle_year", 2000),
                    "transmission": data.get("vehicle_transmission", "MANUAL"),
                    "data_mode": DataMode.SYNTHETIC,
                },
            )
        if step >= 5 and all(
            data.get(field) is not None for field in ("city", "uf", "latitude", "longitude")
        ):
            area, created = InstructorServiceArea.objects.update_or_create(
                profile=profile,
                defaults={
                    "city": data["city"],
                    "uf": data["uf"],
                    "public_service_location": Point(
                        data["longitude"], data["latitude"], srid=4326
                    ),
                    "private_location": None,
                    "radius_km": data.get("radius_km", 10),
                },
            )
            if created and data.get("location_authorized"):
                grant_service_location_authorization(
                    actor=profile.person.account,
                    service_area=area,
                    purpose="SYNTHETIC_MARKETPLACE_DISCOVERY",
                    policy_version="DEMO-ONBOARDING-1",
                    reason="DEMO_EXPLICIT_LOCATION_CONSENT",
                    request_id=request.headers.get("X-Request-ID"),
                )
        if data.get("profile_photo") and not profile.profile_photos.exists():
            upload_synthetic_profile_photo(
                actor=profile.person.account,
                instructor=profile,
                upload=data["profile_photo"],
                publication_authorized=data.get("photo_publication_authorized", False),
                notice_version=data.get("photo_notice_version", ""),
            )
        file_types = {
            "credential_file": DocumentRequirement.DocumentType.INSTRUCTOR_AUTHORIZATION,
            "course_file": DocumentRequirement.DocumentType.INSTRUCTOR_COURSE,
            "vehicle_file": DocumentRequirement.DocumentType.VEHICLE_EVIDENCE,
        }
        for field, document_type in file_types.items():
            upload = data.get(field)
            if not upload:
                continue
            requirement, _ = DocumentRequirement.objects.get_or_create(
                uf=data.get("uf", "RS"),
                category=data.get("category", "B"),
                provider_type="INSTRUCTOR",
                rule_version="M1-SYNTHETIC-DOSSIER-1",
                document_type=document_type,
                defaults={
                    "label": DocumentRequirement.DocumentType(document_type).label,
                    "required": False,
                    "requires_validity": False,
                    "active_from": timezone.localdate(),
                },
            )
            upload_synthetic_document(
                actor=profile.person.account,
                instructor=profile,
                requirement=requirement,
                upload=upload,
                vehicle=vehicle if field == "vehicle_file" else None,
                credential_uf=data.get("uf", "RS"),
                private_identifier=data.get("credential_identifier", "")
                if field == "credential_file"
                else "",
                issued_at=data.get("credential_issued_at") if field == "credential_file" else None,
                valid_until=data.get("credential_valid_until")
                if field == "credential_file"
                else None,
            )
        draft.current_step = min(step + 1, 7)
        draft.completed_steps = sorted(set(draft.completed_steps + [step]))
        draft.region = data.get("region", draft.region)
        draft.credential_identifier = data.get("credential_identifier", draft.credential_identifier)
        draft.credential_issued_at = data.get("credential_issued_at", draft.credential_issued_at)
        draft.credential_valid_until = data.get(
            "credential_valid_until", draft.credential_valid_until
        )
        draft.save()
        AuditEvent.objects.create(
            actor=profile.person.account,
            action="discovery.synthetic_onboarding.step_saved",
            target_type="discovery.InstructorProfile",
            target_id=profile.id,
            metadata={"step": step},
        )

    @staticmethod
    def _payload(profile):
        draft = profile.onboarding_draft
        area = getattr(profile, "service_area", None)
        vehicle = getattr(profile, "vehicle", None)
        offer = profile.offers.filter(is_active=True).order_by("price_amount").first()
        contact = getattr(profile, "contact_channel", None)
        return {
            "id": str(profile.id),
            "current_step": draft.current_step,
            "completed_steps": draft.completed_steps,
            "display_name": profile.display_name,
            "email": profile.person.account.email,
            "categories": profile.categories,
            "transmissions": profile.transmission_options,
            "vehicle_available": profile.vehicle_available,
            "vehicle": (
                {
                    "make": vehicle.make,
                    "model": vehicle.model,
                    "year": vehicle.year,
                    "transmission": vehicle.transmission,
                }
                if vehicle
                else None
            ),
            "service_area": (
                {
                    "city": area.city,
                    "uf": area.uf,
                    "radius_km": area.radius_km,
                    "region": draft.region,
                }
                if area
                else None
            ),
            "location_authorized": bool(
                area and area.authorization_history.filter(revoked_at__isnull=True).exists()
            ),
            "photo_present": profile.profile_photos.exists(),
            "document_types": list(
                profile.documents.values_list("requirement__document_type", flat=True)
            ),
            "profile_status": profile.profile_status,
            "offer": (
                {
                    "price_amount": str(offer.price_amount),
                    "duration_minutes": offer.duration_minutes,
                    "currency": offer.currency,
                }
                if offer
                else None
            ),
            "whatsapp_configured": bool(contact and contact.is_active),
        }


class DemoInstructorOnboardingSubmitView(APIView):
    permission_classes = [IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        profile = getattr(getattr(request.user, "person", None), "instructor_profile", None)
        if not profile or not profile.is_demo:
            return Response({"detail": "Cadastro não encontrado."}, status=404)
        if profile.profile_status != InstructorProfile.Status.DRAFT:
            return Response({"detail": "Cadastro já enviado."}, status=409)
        submit_profile(
            actor=request.user, profile=profile, request_id=request.headers.get("X-Request-ID")
        )
        AuditEvent.objects.create(
            actor=request.user,
            action="discovery.synthetic_onboarding.completed",
            target_type="discovery.InstructorProfile",
            target_id=profile.id,
            metadata={"completed_steps": profile.onboarding_draft.completed_steps},
        )
        return Response({"id": str(profile.id), "profile_status": profile.profile_status})
