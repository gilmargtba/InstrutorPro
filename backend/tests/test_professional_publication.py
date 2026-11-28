from datetime import timedelta

import pytest
from django.contrib import admin
from django.contrib.auth.models import Permission
from django.contrib.gis.geos import Point
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Account
from apps.audit.models import AuditEvent
from apps.discovery.models import (
    InstructorProfile,
    InstructorServiceArea,
    LocationPublicationAuthorization,
    ProfessionalVerification,
    PublicationDecision,
)
from apps.discovery.selectors import search_demo_instructors
from apps.discovery.services import (
    InvalidWorkflowTransition,
    PublicationPermissionDenied,
    approve_publication,
    decide_publication,
    grant_service_location_authorization,
    revoke_service_location_authorization,
    start_review,
    submit_profile,
    verify_professional,
)
from apps.marketplace.analytics import normalize_brazilian_whatsapp
from apps.marketplace.models import (
    DataMode,
    InstructorContactChannel,
    InstructorOffer,
    MarketplaceEvent,
)
from apps.people.models import Person, RoleAssignment


@pytest.fixture
def actor(db):
    a = Account.objects.create_user(
        username="reviewer", email="reviewer@example.invalid", password="x"
    )
    a.user_permissions.add(
        Permission.objects.get(
            content_type__app_label="discovery", codename="manage_instructor_publication"
        )
    )
    return a


def make_profile(actor, **overrides):
    n = Account.objects.count()
    account = Account.objects.create_user(
        username=f"demo-{n}", email=f"demo-{n}@example.invalid", password="x"
    )
    person = Person.objects.create(account=account)
    if overrides.pop("role", True):
        RoleAssignment.objects.create(
            person=person, role="INSTRUCTOR", granted_by=actor, grant_reason="DEMO"
        )
    data = {
        "person": person,
        "display_name": "Rafael Demo",
        "categories": ["B"],
        "transmission_options": ["MANUAL"],
        "profile_status": "APPROVED",
        "verification_status": "VERIFIED",
        "verified_until": timezone.now() + timedelta(days=30),
        "publication_status": "APPROVED",
    }
    data.update(overrides)
    profile = InstructorProfile.objects.create(**data)
    InstructorOffer.objects.create(
        instructor=profile,
        category="B",
        price_amount="90.00",
        duration_minutes=60,
        data_mode=DataMode.SYNTHETIC,
    )
    area = InstructorServiceArea.objects.create(
        profile=profile,
        city="Porto Alegre",
        uf="RS",
        public_service_location=Point(-51.2177, -30.0346, srid=4326),
        private_location=None,
        radius_km=10,
        location_authorized=True,
    )
    auth = LocationPublicationAuthorization.objects.create(
        service_area=area,
        purpose="DEMO_DISCOVERY",
        policy_version="DEMO-1",
        authorized_at=timezone.now(),
        actor=actor,
    )
    verification = ProfessionalVerification.objects.create(
        profile=profile,
        provider="SYNTHETIC",
        status=profile.verification_status,
        verified_at=timezone.now(),
        verified_until=profile.verified_until,
        actor=actor,
        reason="DEMO",
    )
    return profile, area, auth, verification


def visible():
    return list(
        search_demo_instructors(latitude=-30.0346, longitude=-51.2177, radius_km=10, category="B")
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("profile_status", "DRAFT"),
        ("profile_status", "UNDER_REVIEW"),
        ("verification_status", "PENDING"),
        ("verification_status", "REJECTED"),
        ("publication_status", "UNPUBLISHED"),
    ],
)
def test_ineligible_states_do_not_appear(actor, field, value):
    make_profile(actor, **{field: value})
    assert visible() == []


@pytest.mark.django_db
def test_expired_does_not_appear(actor):
    make_profile(actor, verified_until=timezone.now() - timedelta(seconds=1))
    assert visible() == []


@pytest.mark.django_db
def test_role_without_profile_does_not_appear(actor):
    a = Account.objects.create_user(username="role", email="role@example.invalid", password="x")
    p = Person.objects.create(account=a)
    RoleAssignment.objects.create(
        person=p, role="INSTRUCTOR", granted_by=actor, grant_reason="DEMO"
    )
    assert visible() == []


@pytest.mark.django_db
def test_unauthorized_location_does_not_appear(actor):
    _, area, _, _ = make_profile(actor)
    revoke_service_location_authorization(actor=actor, service_area=area, reason="DEMO_REVOKE")
    assert visible() == []


@pytest.mark.django_db
@pytest.mark.parametrize("lifecycle", ["BLOCKED", "DEACTIVATED"])
def test_inactive_account_does_not_appear(actor, lifecycle):
    profile, *_ = make_profile(actor)
    a = profile.person.account
    a.lifecycle_status = lifecycle
    a.is_active = False
    a.save()
    assert visible() == []


@pytest.mark.django_db
def test_revoked_role_does_not_appear(actor):
    profile, *_ = make_profile(actor)
    role = profile.person.role_assignments.get()
    role.revoked_at = timezone.now()
    role.save()
    assert visible() == []


@pytest.mark.django_db
def test_approved_appears_radius_and_filters_work(actor):
    profile, *_ = make_profile(actor)
    assert visible()[0].id == profile.id
    assert not search_demo_instructors(
        latitude=-31, longitude=-52, radius_km=5, category="B"
    ).exists()
    assert not search_demo_instructors(
        latitude=-30.0346, longitude=-51.2177, radius_km=10, category="B", transmission="AUTOMATIC"
    ).exists()


@pytest.mark.django_db
def test_public_marketplace_exposes_offer_but_not_private_contact(actor):
    profile, *_ = make_profile(actor)
    InstructorContactChannel.objects.create(
        instructor=profile,
        whatsapp_e164="+5551999990001",
        data_mode=DataMode.SYNTHETIC,
    )
    client = APIClient()
    params = {
        "latitude": -30.0346,
        "longitude": -51.2177,
        "radius_km": 10,
        "category": "B",
        "ordering": "price",
        "max_price": "100.00",
    }
    response = client.get("/api/v1/instructors/search/", params)
    assert response.status_code == 200
    result = response.json()["results"][0]
    assert result["price_amount"] == 90.0
    assert result["duration_minutes"] == 60
    assert "demo_rating" not in result
    assert "demo_price" not in result
    assert "+5551999990001" not in str(response.data)
    assert (
        MarketplaceEvent.objects.filter(event_type=MarketplaceEvent.Type.SEARCH_PERFORMED).count()
        == 1
    )
    assert (
        MarketplaceEvent.objects.filter(
            event_type=MarketplaceEvent.Type.SEARCH_RESULT_IMPRESSION,
            instructor=profile,
        ).count()
        == 1
    )


@pytest.mark.django_db
def test_profile_and_whatsapp_events_are_deduplicated_without_exposing_number(actor):
    profile, *_ = make_profile(actor)
    InstructorContactChannel.objects.create(
        instructor=profile,
        whatsapp_e164="+5551999990001",
        data_mode=DataMode.SYNTHETIC,
    )
    client = APIClient()
    profile_url = f"/api/v1/instructors/{profile.id}/"
    assert client.get(profile_url).status_code == 200
    assert client.get(profile_url).status_code == 200
    assert (
        MarketplaceEvent.objects.filter(
            event_type=MarketplaceEvent.Type.INSTRUCTOR_PROFILE_VIEWED,
            instructor=profile,
        ).count()
        == 1
    )

    contact_url = f"/api/v1/instructors/{profile.id}/whatsapp-contact/"
    first = client.post(contact_url, {"category": "B", "source": "public-profile"}, format="json")
    second = client.post(contact_url, {"category": "B", "source": "public-profile"}, format="json")
    assert first.status_code == 200
    assert first.json()["unique_contact"] is True
    assert second.json()["unique_contact"] is False
    assert first.json()["destination_url"].startswith("https://wa.me/5551999990001?")
    assert "whatsapp_e164" not in first.json()
    assert (
        MarketplaceEvent.objects.filter(
            event_type=MarketplaceEvent.Type.WHATSAPP_CONTACT_CLICKED,
            instructor=profile,
        ).count()
        == 1
    )


@pytest.mark.parametrize(
    ("raw", "normalized"),
    [
        ("(51) 99999-0001", "+5551999990001"),
        ("+55 51 99999-0001", "+5551999990001"),
    ],
)
def test_whatsapp_normalization(raw, normalized):
    assert normalize_brazilian_whatsapp(raw) == normalized


@pytest.mark.parametrize("raw", ["", "123", "00 99999-0001", "51 999-0001"])
def test_whatsapp_normalization_rejects_invalid_numbers(raw):
    with pytest.raises(ValueError):
        normalize_brazilian_whatsapp(raw)


@pytest.mark.django_db
def test_suspend_unpublish_preserve_history_and_audit(actor):
    profile, *_ = make_profile(actor)
    decide_publication(actor=actor, profile=profile, decision="SUSPEND", reason="DEMO_SUSPEND")
    assert visible() == []
    decide_publication(actor=actor, profile=profile, decision="UNPUBLISH", reason="DEMO_UNPUBLISH")
    assert visible() == []
    assert PublicationDecision.objects.filter(profile=profile).count() == 2
    assert AuditEvent.objects.filter(target_id=profile.id).count() == 2


@pytest.mark.django_db
def test_unauthorized_actor_cannot_publish(actor):
    profile, *_ = make_profile(actor, publication_status="UNPUBLISHED")
    other = Account.objects.create_user(
        username="other", email="other@example.invalid", password="x"
    )
    with pytest.raises(PublicationPermissionDenied):
        decide_publication(actor=other, profile=profile, decision="APPROVE", reason="NO")


@pytest.mark.django_db
def test_location_revocation_removes_and_preserves_history(actor):
    _, area, auth, _ = make_profile(actor)
    revoke_service_location_authorization(actor=actor, service_area=area, reason="DEMO_REVOKE")
    assert visible() == []
    assert area.authorization_history.count() == 1


@pytest.mark.django_db
def test_complete_workflow_and_audit(actor):
    profile, area, _, _ = make_profile(
        actor,
        profile_status="DRAFT",
        verification_status="NOT_STARTED",
        verified_until=None,
        publication_status="UNPUBLISHED",
    )
    # Replace fixture authorization so the consent transition is exercised.
    area.location_authorized = False
    from apps.discovery.models import allow_critical_state_mutation

    with allow_critical_state_mutation():
        area.save(update_fields=["location_authorized"])
    area.authorization_history.all().delete()
    submit_profile(actor=profile.person.account, profile=profile)
    start_review(actor=actor, profile=profile)
    verify_professional(actor=actor, profile=profile)
    grant_service_location_authorization(
        actor=profile.person.account,
        service_area=area,
        purpose="SYNTHETIC_MARKETPLACE_DISCOVERY",
        policy_version="DEMO-1",
        reason="DEMO_CONSENT",
    )
    approve_publication(actor=actor, profile=profile, reason="DEMO_APPROVE")
    profile.refresh_from_db()
    assert (profile.profile_status, profile.verification_status, profile.publication_status) == (
        "APPROVED",
        "VERIFIED",
        "APPROVED",
    )
    assert (
        AuditEvent.objects.filter(
            target_id=profile.id,
            action__in=[
                "discovery.profile_submitted",
                "discovery.profile_review_started",
                "discovery.verification_verified",
                "discovery.location_authorized",
                "discovery.publication_approve",
            ],
        ).count()
        == 5
    )


@pytest.mark.django_db
@override_settings(
    REAL_PRODUCTION_AUTHORIZATION="CONTROLLED_PILOT",
    REAL_INSTRUCTOR_REGISTRATION=True,
)
def test_real_manual_verification_requires_provenance_and_no_document_upload(actor):
    profile, *_ = make_profile(
        actor,
        is_demo=False,
        profile_status="DRAFT",
        verification_status="NOT_STARTED",
        verified_until=None,
        publication_status="UNPUBLISHED",
    )
    profile.offers.update(data_mode=DataMode.REAL)

    submit_profile(actor=profile.person.account, profile=profile, reason="PILOT_SUBMISSION")
    start_review(actor=actor, profile=profile, reason="PILOT_REVIEW")
    with pytest.raises(InvalidWorkflowTransition, match="autoridade e método"):
        verify_professional(actor=actor, profile=profile, reason="PILOT_VERIFY")

    verification = verify_professional(
        actor=actor,
        profile=profile,
        reason="PILOT_VERIFY",
        authority="DETRAN-RS",
        method="MANUAL_VISUAL_NO_RETENTION",
        provenance_reference="operator-check-001",
    )
    approve_publication(actor=actor, profile=profile, reason="PILOT_APPROVE")
    profile.refresh_from_db()

    assert verification.provider == "MANUAL_NO_FILE"
    assert verification.authority == "DETRAN-RS"
    assert profile.publication_status == "APPROVED"
    assert not profile.documents.exists()


@pytest.mark.django_db
def test_invalid_transition_and_direct_state_change_are_blocked(actor):
    profile, *_ = make_profile(
        actor,
        profile_status="DRAFT",
        verification_status="NOT_STARTED",
        publication_status="UNPUBLISHED",
    )
    with pytest.raises(InvalidWorkflowTransition):
        start_review(actor=actor, profile=profile)
    profile.publication_status = "APPROVED"
    with pytest.raises(ValueError, match="domain service"):
        profile.save()


@pytest.mark.django_db
def test_demo_onboarding_submits_without_auto_publication():
    response = APIClient().post(
        "/api/v1/demo/instructor-onboarding/",
        {
            "email": "alex-instructor@example.invalid",
            "password": "DemoSeguro123!",
            "prerequisite_accepted": True,
            "display_name": "Alex Demo",
            "city": "Porto Alegre",
            "uf": "RS",
            "category": "B",
            "vehicle_available": True,
            "vehicle_make": "Marca Demo",
            "vehicle_model": "Modelo Demo",
            "vehicle_year": 2024,
            "vehicle_transmission": "MANUAL",
            "transmissions": ["MANUAL"],
            "radius_km": 10,
            "latitude": -30.0346,
            "longitude": -51.2177,
            "location_authorized": True,
            "credential_type": "CREDENCIAL_DEMO",
            "credential_uf": "RS",
            "credential_validity": "12/2027",
            "synthetic_data_confirmed": True,
        },
        format="json",
    )
    assert response.status_code == 201
    profile = InstructorProfile.objects.get(pk=response.json()["id"])
    assert profile.profile_status == "SUBMITTED" and profile.publication_status == "UNPUBLISHED"
    assert (
        profile.service_area.private_location is None and profile.service_area.location_authorized
    )
    assert AuditEvent.objects.filter(target_id=profile.id).count() == 3
    assert profile.vehicle.model == "Modelo Demo"
    assert profile.prerequisite_acceptances.count() == 1
    assert profile.person.account.check_password("DemoSeguro123!")
    assert InstructorProfile in admin.site._registry


@pytest.mark.django_db
def test_api_excludes_private_location(actor):
    make_profile(actor)
    r = APIClient().get(
        "/api/v1/instructors/search/",
        {"latitude": -30.0346, "longitude": -51.2177, "radius_km": 10, "category": "B"},
    )
    assert r.status_code == 200 and r.json()["count"] == 1
    assert "private_location" not in r.json()["results"][0]


@pytest.mark.django_db
def test_search_accepts_arbitrary_radius_and_unlimited_distance(actor):
    make_profile(actor)
    params = {"latitude": -31, "longitude": -52, "category": "B"}
    endpoint = "/api/v1/instructors/search/"
    assert APIClient().get(endpoint, {**params, "radius_km": 10}).json()["count"] == 0
    arbitrary = APIClient().get(endpoint, {**params, "radius_km": 200})
    unlimited = APIClient().get(endpoint, params)
    assert arbitrary.status_code == 200 and arbitrary.json()["count"] == 1
    assert unlimited.status_code == 200 and unlimited.json()["count"] == 1
    assert unlimited.json()["results"][0]["distance_km"] > 10


@pytest.mark.django_db
@pytest.mark.parametrize("category", ["A", "C", "D", "E"])
def test_search_accepts_published_categories_with_matching_active_offer(actor, category):
    profile, *_ = make_profile(actor, categories=[category])
    InstructorOffer.objects.create(
        instructor=profile,
        category=category,
        price_amount="120.00",
        duration_minutes=50,
        data_mode=DataMode.SYNTHETIC,
    )
    params = {"latitude": -30.0346, "longitude": -51.2177, "category": category}
    response = APIClient().get("/api/v1/instructors/search/", params)
    assert response.status_code == 200
    assert response.json()["count"] == 1
    assert response.json()["results"][0]["price_amount"] == 120.0
    assert (
        APIClient().get("/api/v1/instructors/search/", {**params, "category": "B"}).json()["count"]
        == 0
    )
    InstructorOffer.objects.filter(instructor=profile, category=category).update(is_active=False)
    assert APIClient().get("/api/v1/instructors/search/", params).json()["count"] == 0


@pytest.mark.django_db
def test_search_without_category_finds_only_declared_active_offer(actor):
    profile, *_ = make_profile(actor, categories=["A"])
    InstructorOffer.objects.create(
        instructor=profile,
        category="A",
        price_amount="120.00",
        duration_minutes=50,
        data_mode=DataMode.SYNTHETIC,
    )
    params = {"latitude": -30.0346, "longitude": -51.2177}
    endpoint = "/api/v1/instructors/search/"
    response = APIClient().get(endpoint, params)
    assert response.status_code == 200
    assert response.json()["count"] == 1
    assert response.json()["results"][0]["offer_category"] == "A"
    assert response.json()["results"][0]["price_amount"] == 120.0
    assert APIClient().get(endpoint, {**params, "category": "B"}).json()["count"] == 0
    InstructorOffer.objects.filter(instructor=profile, category="A").update(is_active=False)
    assert APIClient().get(endpoint, params).json()["count"] == 0


@pytest.mark.django_db
def test_public_profile_preserves_selected_active_offer_category(actor):
    profile, *_ = make_profile(actor, categories=["A", "B"])
    offer_a = InstructorOffer.objects.create(
        instructor=profile,
        category="A",
        price_amount="120.00",
        duration_minutes=50,
        data_mode=DataMode.SYNTHETIC,
    )
    endpoint = f"/api/v1/instructors/{profile.id}/"
    selected = APIClient().get(endpoint, {"category": "A"})
    assert selected.status_code == 200
    assert selected.json()["offer_category"] == "A"
    assert selected.json()["price_amount"] == 120.0
    assert [option["category"] for option in selected.json()["lesson_options"]] == ["A", "B"]
    assert selected.json()["lesson_options"][0] == {
        "category": "A",
        "price_amount": 120.0,
        "duration_minutes": 50,
    }
    offer_a.is_active = False
    offer_a.save(update_fields=["is_active"])
    assert APIClient().get(endpoint, {"category": "A"}).status_code == 404
    remaining = APIClient().get(endpoint, {"category": "B"}).json()
    assert remaining["offer_category"] == "B"
    assert [option["category"] for option in remaining["lesson_options"]] == ["B"]


@pytest.mark.django_db
def test_whatsapp_refuses_category_without_active_offer(actor):
    profile, *_ = make_profile(actor, categories=["A"])
    InstructorContactChannel.objects.create(
        instructor=profile,
        whatsapp_e164="+5551999990001",
        data_mode=DataMode.SYNTHETIC,
    )
    endpoint = f"/api/v1/instructors/{profile.id}/whatsapp-contact/"
    response = APIClient().post(endpoint, {"category": "A", "source": "search-card"})
    assert response.status_code == 400


@pytest.mark.django_db
def test_unlimited_search_excludes_profile_without_public_point(actor):
    _, area, *_ = make_profile(actor)
    area.public_service_location = None
    area.save(update_fields=["public_service_location"])
    response = APIClient().get(
        "/api/v1/instructors/search/",
        {"latitude": -30.0346, "longitude": -51.2177, "category": "B"},
    )
    assert response.status_code == 200 and response.json()["count"] == 0


@pytest.mark.django_db
def test_search_uses_canonical_uf_alongside_postgis_coordinates(actor):
    make_profile(actor)
    params = {"latitude": -30.0346, "longitude": -51.2177, "radius_km": 10, "category": "B"}
    assert (
        APIClient().get("/api/v1/instructors/search/", {**params, "uf": "RS"}).json()["count"] == 1
    )
    assert (
        APIClient().get("/api/v1/instructors/search/", {**params, "uf": "DF"}).json()["count"] == 0
    )
    invalid = APIClient().get("/api/v1/instructors/search/", {**params, "uf": "Distrito Federal"})
    assert invalid.status_code == 400


@pytest.mark.django_db
def test_national_summary_counts_only_published_instructors(actor):
    first, *_ = make_profile(actor)
    second, *_ = make_profile(actor)
    make_profile(actor, publication_status="UNPUBLISHED")
    profile, area, *_ = make_profile(actor)
    area.uf = "SP"
    area.city = "São Paulo"
    area.save(update_fields=["uf", "city"])

    response = APIClient().get("/api/v1/instructors/states/")

    assert response.status_code == 200
    assert response.json() == {
        "states": [
            {
                "uf": "RS",
                "count": 2,
                "search_location": "Porto Alegre",
                "cities": [
                    {
                        "name": "Porto Alegre",
                        "count": 2,
                        "instructors": [
                            {
                                "id": str(profile.id),
                                "display_name": profile.display_name,
                                "latitude": -30.0346,
                                "longitude": -51.2177,
                                "categories": ["B"],
                                "profile_photo_url": None,
                                "price_amount": 90.0,
                                "offer_category": "B",
                                "price_from": False,
                                "duration_minutes": 60,
                                "vehicle": None,
                            }
                            for profile in sorted(
                                (first, second), key=lambda item: (item.display_name, item.id)
                            )
                        ],
                    }
                ],
            },
            {
                "uf": "SP",
                "count": 1,
                "search_location": "São Paulo",
                "cities": [
                    {
                        "name": "São Paulo",
                        "count": 1,
                        "instructors": [
                            {
                                "id": str(profile.id),
                                "display_name": profile.display_name,
                                "latitude": -30.0346,
                                "longitude": -51.2177,
                                "categories": ["B"],
                                "profile_photo_url": None,
                                "price_amount": 90.0,
                                "offer_category": "B",
                                "price_from": False,
                                "duration_minutes": 60,
                                "vehicle": None,
                            }
                        ],
                    }
                ],
            },
        ]
    }


@pytest.mark.django_db
def test_city_summary_and_city_search_only_include_matching_published_profiles(actor):
    first, *_ = make_profile(actor)
    second, area, *_ = make_profile(actor)
    area.city = "Caxias do Sul"
    area.public_service_location = Point(-51.18, -29.17, srid=4326)
    area.save(update_fields=["city", "public_service_location"])
    response = APIClient().get("/api/v1/instructors/states/")
    assert response.status_code == 200
    assert response.json()["states"][0]["cities"] == [
        {
            "name": "Caxias do Sul",
            "count": 1,
            "instructors": [
                {
                    "id": str(second.id),
                    "display_name": second.display_name,
                    "latitude": -29.17,
                    "longitude": -51.18,
                    "categories": ["B"],
                    "profile_photo_url": None,
                    "price_amount": 90.0,
                    "offer_category": "B",
                    "price_from": False,
                    "duration_minutes": 60,
                    "vehicle": None,
                }
            ],
        },
        {
            "name": "Porto Alegre",
            "count": 1,
            "instructors": [
                {
                    "id": str(first.id),
                    "display_name": first.display_name,
                    "latitude": -30.0346,
                    "longitude": -51.2177,
                    "categories": ["B"],
                    "profile_photo_url": None,
                    "price_amount": 90.0,
                    "offer_category": "B",
                    "price_from": False,
                    "duration_minutes": 60,
                    "vehicle": None,
                }
            ],
        },
    ]
    search = APIClient().get(
        "/api/v1/instructors/search/",
        {"latitude": -29.17, "longitude": -51.18, "uf": "RS", "city": "Caxias do Sul"},
    )
    assert search.status_code == 200
    assert search.json()["count"] == 1
    assert search.json()["results"][0]["city"] == "Caxias do Sul"
    assert (
        APIClient()
        .get(
            "/api/v1/instructors/search/",
            {"latitude": -29.17, "longitude": -51.18, "uf": "SP", "city": "Caxias do Sul"},
        )
        .json()["count"]
        == 0
    )


@pytest.mark.django_db
@override_settings(INSTRUCTOR_SEARCH_MAX_RESULTS=1)
def test_city_link_keeps_selected_published_instructor_in_limited_results(actor):
    _, near_area, *_ = make_profile(actor)
    near_area.city = "Caxias do Sul"
    near_area.save(update_fields=["city"])
    selected, area, *_ = make_profile(actor)
    area.city = "Caxias do Sul"
    area.public_service_location = Point(-51.18, -29.17, srid=4326)
    area.save(update_fields=["city", "public_service_location"])
    response = APIClient().get(
        "/api/v1/instructors/search/",
        {
            "latitude": -30.0346,
            "longitude": -51.2177,
            "uf": "RS",
            "city": "Caxias do Sul",
            "focus_id": str(selected.id),
        },
    )
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["results"]] == [str(selected.id)]

    other_city = APIClient().get(
        "/api/v1/instructors/search/",
        {
            "latitude": -30.0346,
            "longitude": -51.2177,
            "uf": "RS",
            "city": "Porto Alegre",
            "focus_id": str(selected.id),
        },
    )
    assert other_city.status_code == 200
    assert str(selected.id) not in {item["id"] for item in other_city.json()["results"]}


@pytest.mark.django_db
@pytest.mark.parametrize(
    "params",
    [
        {},
        {"latitude": 91, "longitude": 0, "radius_km": 5, "category": "B"},
        {"latitude": 0, "longitude": 0, "radius_km": 0, "category": "B"},
        {"latitude": 0, "longitude": 0, "radius_km": 5001, "category": "B"},
        {"latitude": 0, "longitude": 0, "category": "F"},
    ],
)
def test_invalid_api(params):
    assert APIClient().get("/api/v1/instructors/search/", params).status_code == 400
