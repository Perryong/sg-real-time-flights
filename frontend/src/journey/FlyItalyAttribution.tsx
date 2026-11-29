export function FlyItalyAttribution({ description = "Adapted receiver data from" }: { description?: string }) {
  return <>
    {description} <a href="https://flyitalyadsb.com/data/api/docs/history/" target="_blank" rel="noreferrer">FlyItalyADSB</a>
    {" · "}<a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>
  </>;
}
