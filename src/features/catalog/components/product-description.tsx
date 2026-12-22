/** Small, safe renderer for the Markdown subset used in product descriptions. */
export function ProductDescription({ source }: { source: string }) {
  const blocks: string[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length) blocks.push(`\u0000list:${list.join('\u0001')}`);
    list = [];
  };

  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (/^[-*] /.test(line)) {
      list.push(line.slice(2));
      continue;
    }
    flushList();
    blocks.push(line);
  }
  flushList();

  return (
    <div className="text-fg-muted max-w-prose space-y-4 leading-relaxed">
      {blocks.map((block) => {
        const key = block;
        if (block.startsWith('\u0000list:'))
          return (
            <ul
              key={key}
              className="list-disc space-y-2 pl-6 marker:text-accent"
            >
              {block
                .slice(6)
                .split('\u0001')
                .map((item) => (
                  <li key={`${block}-${item}`}>{item}</li>
                ))}
            </ul>
          );
        const heading = block.match(/^(#{1,3})\s+(.+)$/);
        if (heading) {
          const text = heading.at(2) ?? '';
          return heading.at(1)?.length === 1 ? (
            <h3 key={key} className="text-fg text-xl font-semibold">
              {text}
            </h3>
          ) : (
            <h4 key={key} className="text-fg text-lg font-semibold">
              {text}
            </h4>
          );
        }
        if (block.startsWith('> '))
          return (
            <blockquote
              key={key}
              className="border-l-2 border-accent pl-4 italic"
            >
              {block.slice(2)}
            </blockquote>
          );
        return <p key={key}>{block}</p>;
      })}
    </div>
  );
}
