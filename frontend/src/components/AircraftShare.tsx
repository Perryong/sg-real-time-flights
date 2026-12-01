import { useId, useRef, useState } from "react";
import { Share2 } from "lucide-react";

export default function AircraftShare({ url }: { url?: string }) {
  const [link, setLink] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const controls = useId();

  const share = async () => {
    if (!url) return;
    try {
      if (navigator.share) {
        await navigator.share({ url });
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    setLink(url);
    setMessage("");
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setMessage("Link copied.");
    } catch {
      field.current?.focus();
      field.current?.select();
      setMessage("Copy the selected link.");
    }
  };

  if (!url && !link) return null;
  return (
    <div className="aircraft-share">
      {url && <button type="button" className="aircraft-share-button" onClick={share}
        aria-expanded={!!link} aria-controls={link ? controls : undefined}>
        <Share2 size={15} aria-hidden="true" />
        Share this aircraft
      </button>}
      {link && <div id={controls} className="aircraft-share-copy">
        <input ref={field} aria-label="Aircraft link" readOnly value={link} onFocus={e => e.currentTarget.select()} />
        <button type="button" className="aircraft-share-button" onClick={copy}>Copy link</button>
        <span role="status">{message}</span>
      </div>}
    </div>
  );
}
