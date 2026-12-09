/**
 * A create that needs its collection linked to another artifact first (a backlog item needs a
 * Number provider under `numbered_by`) sets that up with the person, then creates.
 *
 * The store refuses such a create with "no <edge> artifact for this collection". The created type's
 * `ui.setup` names, per edge, the type of artifact the edge points to. The person is asked for that
 * type's editable fields, the artifact is made in the same collection, the collection is linked to
 * it under the edge, and the create is sent again. A type that names nothing for the edge is
 * refused as before, with the store's reason.
 */
import type { ArtifactCreate, ArtifactResponse } from '@/api/types/artifact';
import { addArtifactToWorkspace } from '@/api/workspaces';
import { linkArtifact } from '@/api/artifacts';
import { getContentTypeById, type ContentTypeDefinition } from '@/registry/content-types';
import type { ConfirmContextValue } from '@/context/dialog/types';
import { errorDetail } from '@/utils/errorDetail';
import { safeParseArtifactContext, stringifyArtifactContext } from '@/utils/artifactContext';
import { SetupForm } from '@/components/common/SetupForm';

const MISSING_EDGE = /no (\S+) artifact for this collection/;

/** The edge a refused create names as missing, or null. */
export function missingEdge(err: unknown): string | null {
  const status = (err as { response?: { status?: number } })?.response?.status;
  if (status !== 409) return null;
  return MISSING_EDGE.exec(errorDetail(err, ''))?.[1] ?? null;
}

/** The fields the person fills in for an artifact of `type`: its title and its editable record
 *  fields, each with a label and whether it holds a whole number. */
export function setupFields(type: ContentTypeDefinition): { path: string; label: string; integer: boolean }[] {
  const schema = type.contextSchema ?? {};
  const fields = [{ path: 'title', label: 'Name', integer: false }];
  for (const f of type.record?.fields ?? []) {
    if (!f.editable || f.path === 'title') continue;
    const kind = (schema[f.path] as { type?: string } | undefined)?.type;
    fields.push({ path: f.path, label: f.label || f.path, integer: kind === 'integer' });
  }
  return fields;
}

function contentTypeOf(input: ArtifactCreate): string {
  return input.content_type || String(safeParseArtifactContext(input.context).content_type ?? '');
}

/**
 * Create `input` in `containerId`. When the store says the collection lacks an edge the created
 * type's `ui.setup` names, ask the person for the artifact it points to, make and link it, and
 * create again. Null when the person cancels; a refusal it cannot set up is thrown as it came.
 */
export async function createSettingUp(
  containerId: string,
  input: ArtifactCreate,
  dialog: ConfirmContextValue | undefined,
  containerName = 'this collection',
): Promise<ArtifactResponse | null> {
  try {
    return await addArtifactToWorkspace(containerId, input);
  } catch (err) {
    const edge = missingEdge(err);
    const created = getContentTypeById(contentTypeOf(input));
    const setupType = edge ? created?.setup?.[edge] : undefined;
    const provider = setupType ? getContentTypeById(setupType) : undefined;
    if (!edge || !created || !provider || !dialog) throw err;

    const fields = setupFields(provider);
    const values: Record<string, string> = { title: `${containerName} ${provider.label.toLowerCase()}` };
    const go = await dialog.confirm({
      title: `Set up ${provider.label.toLowerCase()} for ${containerName}`,
      confirmLabel: `Set up and create`,
      customContent: (
        <SetupForm fields={fields} values={values}
          about={`A ${created.label.toLowerCase()} takes what ${containerName}'s ${provider.label.toLowerCase()} gives it. `
            + `${containerName} has none yet; this makes one here and links it.`} />
      ),
    });
    if (!go) return null;

    const context: Record<string, unknown> = { content_type: setupType };
    for (const f of fields) {
      const raw = (values[f.path] ?? '').trim();
      if (!raw) continue;
      context[f.path] = f.integer ? Number(raw) : raw;
    }
    const made = await addArtifactToWorkspace(containerId, {
      content: '', content_type: setupType, context: stringifyArtifactContext(context),
    });
    await linkArtifact(containerId, String(made.id), edge);
    return await addArtifactToWorkspace(containerId, input);
  }
}
