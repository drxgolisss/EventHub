export const healthPath = "/api/health";

export interface HealthResponse {
  status: "ok";
}

export interface ApiErrorResponse {
  error: {
    code: "NOT_FOUND" | "METHOD_NOT_ALLOWED" | "DATABASE_UNAVAILABLE" | "INVALID_INPUT" | "UNAUTHENTICATED" | "FORBIDDEN" | "CONFLICT" | "INTERNAL_ERROR";
    message: string;
  };
}

export type HealthResult = HealthResponse | ApiErrorResponse;

export type ClubRole = "OWNER" | "ORGANIZER" | "MEMBER";
export interface User { id: string; name: string }
export interface Membership { club_id: string; name: string; role: ClubRole }
export interface MeResponse {
  user: User | null;
  memberships: Membership[];
  localLoginEnabled: boolean;
}
export interface EventRecord {
  id: string;
  club_id: string;
  title: string;
  venue: string;
  capacity: number;
  registration_closes_at: string;
  check_in_closes_at: string;
  starts_at: string;
  status: "DRAFT" | "PUBLISHED";
  registration_closed?: boolean;
  confirmed_count?: number;
  offered_count?: number;
  waitlisted_count?: number;
}
export interface CreateEventRequest {
  clubId: string;
  templateId: string;
  title: string;
  venue: string;
  capacity?: number;
  registrationClosesAt: string;
  checkInClosesAt: string;
  startsAt: string;
}
export interface TemplateRecord {
  id: string;
  name: string;
  version: number;
  settings: { capacity: number };
}

export type EntryStatus = "CONFIRMED" | "WAITLISTED" | "OFFERED" | "WITHDRAWN" | "CANCELLED";
export interface EntryOffer { id: string; expires_at: string }
export interface ParticipantEntry {
  id: string;
  event_id: string;
  event_title: string;
  status: EntryStatus;
  offer: EntryOffer | null;
}
export interface OrganizerEntry {
  id: string;
  user_id: string;
  user_name: string;
  status: EntryStatus;
  registered_at: string;
  offer: EntryOffer | null;
}
export interface EntryNotification {
  id: string | number;
  message: string;
  created_at: string;
  offer_id: string;
}
