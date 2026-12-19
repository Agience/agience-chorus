/** The items a confirm grants access to, by title. */
export default function ReachList({ titles }: { titles: string[] }) {
  return (
    <ul className="max-h-48 list-disc overflow-auto pl-5 text-sm" aria-label="Items it reaches">
      {titles.map((t, i) => <li key={i}>{t}</li>)}
    </ul>
  );
}
