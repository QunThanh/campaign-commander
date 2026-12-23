interface Mark { at: number; name: string }
interface Props {
  name: string;
  value: number;
  min?: number;
  max?: number;
  text: string;
  marks?: Mark[];
}

/** A bar with marks at the values that matter. When it can go below zero, it grows from the zero point. */
export function Bar({ name, value, min = 0, max = 1, text, marks = [] }: Props) {
  const place = (at: number) => ((Math.max(min, Math.min(max, at)) - min) / (max - min)) * 100;
  const [from, to] = [place(0), place(value)].sort((a, b) => a - b) as [number, number];
  return (
    <div className="bar">
      <p><span>{name}</span><strong>{text}</strong></p>
      <div className="track" role="meter" aria-label={name} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={text}>
        <i className={value < 0 ? 'fill bad' : 'fill'} style={{ left: `${from}%`, width: `${to - from}%` }} />
        {marks.map((mark) => <i key={mark.at} className="mark" title={mark.name} style={{ left: `${place(mark.at)}%` }} />)}
      </div>
    </div>
  );
}
