// The platform's media types, as its runtime feed gives them (`ContentTypesProvider`): the build
// carries none when crystal's types are not beside it.
export const MEDIA_TYPES = [
  { content_type: 'image/*', definition: { ui: { viewer: 'image' } } },
  { content_type: 'audio/*', definition: { ui: { viewer: 'audio' } } },
  { content_type: 'video/*', definition: { ui: { viewer: 'video' } } },
  { content_type: 'application/pdf', definition: { ui: { viewer: 'application-pdf' } } },
  { content_type: 'text/plain', definition: { ui: { viewer: 'text-plain' } } },
];
