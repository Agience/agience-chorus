// api/types/grant.ts
//
// Types aligned with the /grants router (grants_router.py).

// Body you POST to /grants
export interface GrantCreate {
  resource_id: string;
  grantee_type?: string;        // "user" | "invite"
  grantee_id?: string;          // user_id for direct grant; omit for invite
  // CRUDEASIO permission flags
  can_create?: boolean;
  can_read?: boolean;
  can_update?: boolean;
  can_delete?: boolean;
  can_evict?: boolean;
  can_invoke?: boolean;
  can_add?: boolean;
  can_share?: boolean;
  can_admin?: boolean;
  /** The actions granted, as a role Mantle answers names them. */
  actions?: string[];
  // Invite targeting (optional)
  target_entity?: string;
  target_entity_type?: string;
  max_claims?: number;
  requires_identity?: boolean;
  name?: string;
  notes?: string;
  expires_at?: string;
  state?: string;
  // An invite's item, by the name the owner confirmed (review 14).
  resource_name?: string;
  // The digest of Origin's preview the owner confirmed (review 15).
  preview?: string;
}

// Body you PATCH to /grants/{grant_id}
export interface GrantUpdate {
  max_claims?: number;
  state?: string;
  name?: string;
  notes?: string;
  expires_at?: string | null;
  can_create?: boolean;
  can_read?: boolean;
  can_update?: boolean;
  can_delete?: boolean;
  can_evict?: boolean;
  can_invoke?: boolean;
  can_add?: boolean;
  can_share?: boolean;
  can_admin?: boolean;
}

// What grant endpoints return
export interface GrantResponse {
  id: string;
  resource_id: string;
  grantee_type: string;
  grantee_id: string;
  granted_by: string;
  can_create: boolean;
  can_read: boolean;
  can_update: boolean;
  can_delete: boolean;
  can_evict: boolean;
  can_invoke: boolean;
  can_add: boolean;
  can_share: boolean;
  can_admin: boolean;
  requires_identity: boolean;
  read_requires_identity?: boolean | null;
  write_requires_identity?: boolean | null;
  invoke_requires_identity?: boolean | null;
  target_entity?: string | null;
  target_entity_type?: string | null;
  max_claims?: number | null;
  claims_count: number;
  state: string;
  name?: string | null;
  notes?: string | null;
  granted_at: string;
  expires_at?: string | null;
  revoked_at?: string | null;
  // What Origin said it invited to, and whom: set on an invite Facet just made (review 14).
  invite_echo?: { resource_id: string; resource_name: string; email: string };
  revoked_by?: string | null;
  accepted_at?: string | null;
  accepted_by?: string | null;
  created_time: string;
  modified_time: string;
  // Only present on an invite's creation or resend response
  claim_url?: string;
  email_sent?: boolean;
}

export type Grant = GrantResponse;
