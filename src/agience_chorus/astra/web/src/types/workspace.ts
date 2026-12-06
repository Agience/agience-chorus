/**
 * Shared workspace types used across the application, in their own module so
 * any component can import them without importing another component.
 */

/** Describes the currently-active content source displayed in the workspace panel. */
export type ActiveSource =
  | { type: 'workspace'; id: string }
  | { type: 'collection'; id: string }
  | { type: 'mcp-server'; id: string }
  | null;
