export interface User {
  id: string;
  email: string;
  name: string;
  picture: string;
  roles?: string[];
  oidc_provider?: string;
  has_password?: boolean;
  /** Whether the person has proved their address; invites sent to it reach them once they have. */
  email_verified?: boolean;
  platform_user_id?: string;
}
