import type { FixRequest, Pothole, Severity } from './model';

export interface NewPothole {
  lat: number;
  lng: number;
  severity: Severity;
  since: string;
  street: string | null;
  district: string | null;
  note: string | null;
}

export interface Session {
  name: string;
  isAdmin: boolean;
}

export interface Store {
  readonly demo: boolean;
  onSession(callback: (session: Session | null) => void): void;
  signIn(asAdmin?: boolean): Promise<void>;
  signOut(): Promise<void>;
  list(): Promise<Pothole[]>;
  add(hole: NewPothole, photo: Blob | null): Promise<string | null>;
  requestFix(id: string, fixedOn: string, photo: Blob | null): Promise<void>;
  pendingRequests(): Promise<FixRequest[]>;
  /** Com data aceita o conserto; com null recusa. */
  reviewFix(id: string, fixedOn: string | null): Promise<void>;
  reopen(id: string): Promise<void>;
  remove(id: string): Promise<void>;
  photoUrl(path: string): string;
}
