import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface SearchFilters { location:string; radius:number|null; category:string; transmission:string; vehicleAvailable:boolean|null; maxPrice:number|null; ordering:'distance'|'price'; }
export interface SearchInstructor { id:string;display_name:string;latitude:number;longitude:number;distance_km:number;categories:string[];offer_category:string;transmission:string;vehicle_available:boolean;price_amount:number;price_from:boolean;duration_minutes:number;vehicle:{make:string;model:string;year:number;transmission:string}|null;availability_summary:string;demo:boolean;profile_photo_url:string|null;verified_claims:string[];city:string;uf:string; }
export interface GeocodingResult { id:string;label:string;latitude:number;longitude:number;place_type:string;city:string;uf:string;uf_resolution:'RESOLVED'|'NEEDS_CONFIRMATION';bbox:number[]|null }
export interface GeocodeResponse { results:GeocodingResult[];provider:string }
interface SearchResponse { count:number;results:SearchInstructor[] }
export interface InstructorDirectoryEntry { id:string;display_name:string;latitude:number;longitude:number;categories?:string[];profile_photo_url?:string|null;price_amount?:number;price_from?:boolean;vehicle?:{make:string;model:string;year:number;transmission:string}|null }
export interface InstructorStateSummary { uf:string;count:number;search_location:string;cities:{name:string;count:number;instructors?:InstructorDirectoryEntry[]}[] }
interface StateSummaryResponse { states:InstructorStateSummary[] }
export interface AvailabilityInterestPolicy { enabled:boolean;retention_days?:number;privacy_notice_version?:string;consent_version?:string;consent_text?:string }
export interface AvailabilityInterestRequest { scope:'UF'|'CITY'|'REGION';city:string;region:string;uf:string;name:string;phone:string;birth_date:string;privacy_notice_version:string;consent_version:string;consent_granted:boolean;idempotency_key:string }

@Injectable({providedIn:'root'})
export class InstructorSearchProvider {
  private readonly http=inject(HttpClient);
  geocode(query:string,limit=5){return this.http.get<GeocodeResponse>('/geocoding/search/',{params:{q:query,limit}})}
  states(){return this.http.get<StateSummaryResponse>('/instructors/states/')}
  availabilityInterestPolicy(){return this.http.get<AvailabilityInterestPolicy>('/marketplace/availability-interest/')}
  submitAvailabilityInterest(data:AvailabilityInterestRequest){return this.http.post<{id:string;expires_at:string}>('/marketplace/availability-interest/',data)}
  withdrawAvailabilityInterest(reference:string,phone:string){return this.http.post('/marketplace/availability-interest/withdraw/',{reference,phone})}
  search(latitude:number,longitude:number,filters:SearchFilters,uf?:string,city?:string,focusId?:string){
    let params=new HttpParams().set('latitude',latitude).set('longitude',longitude).set('ordering',filters.ordering);
    if(filters.category) params=params.set('category',filters.category);
    if(filters.vehicleAvailable!==null) params=params.set('vehicle_available',filters.vehicleAvailable);
    if(filters.radius!==null) params=params.set('radius_km',filters.radius);
    if(uf) params=params.set('uf',uf);
    if(city) params=params.set('city',city);
    if(focusId) params=params.set('focus_id',focusId);
    if(filters.transmission) params=params.set('transmission',filters.transmission);
    if(filters.maxPrice) params=params.set('max_price',filters.maxPrice);
    return this.http.get<SearchResponse>('/instructors/search/',{params});
  }
  profile(id:string){return this.http.get<Record<string,unknown>>(`/instructors/${id}/`)}
  whatsapp(id:string,category:string,source:string){return this.http.post<{destination_url:string;unique_contact:boolean}>(`/instructors/${id}/whatsapp-contact/`,{category,source})}
}
