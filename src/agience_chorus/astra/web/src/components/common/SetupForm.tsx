/** The form a create's setup asks the person to fill in: one labelled input per field, written
 *  into `values` as they type (`createSettingUp`). */
export function SetupForm({ fields, values, about }: {
  fields: { path: string; label: string; integer: boolean }[];
  values: Record<string, string>;
  about: string;
}) {
  return (
    <div className="space-y-3 text-sm" data-testid="setup-form">
      <p className="text-gray-600">{about}</p>
      {fields.map((f) => (
        <label key={f.path} className="block">
          <span className="block text-gray-700">{f.label}</span>
          <input
            aria-label={f.label}
            type={f.integer ? 'number' : 'text'}
            defaultValue={values[f.path]}
            onChange={(e) => { values[f.path] = e.target.value; }}
            className="mt-1 w-full rounded border border-gray-300 px-2 py-1"
          />
        </label>
      ))}
    </div>
  );
}
