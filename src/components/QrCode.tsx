/**
 * @module components/QrCode
 * Scannable SVG QR code for a machine link, drawn without inline styles.
 */
import type { ReactElement } from 'react';
import { encode } from 'uqr';

const QR_BORDER = 2;

/** Props for {@link QrCode}. */
export interface QrCodeProps {
  readonly machineId: string;
  readonly url: string;
}

/** Converts a QR boolean matrix into one SVG path of 1x1 dark modules. */
export function buildQrPath(matrix: readonly (readonly boolean[])[]): string {
  const parts: string[] = [];
  for (const [y, row] of matrix.entries()) {
    for (const [x, dark] of row.entries()) {
      if (dark) parts.push(`M${String(x)} ${String(y)}h1v1h-1z`);
    }
  }
  return parts.join('');
}

/** Renders a scannable SVG QR code and visible link for this machine. */
export function QrCode({ machineId, url }: QrCodeProps): ReactElement {
  const { size, data } = encode(url, { ecc: 'M', border: QR_BORDER });
  return (
    <figure className="qr-card">
      <svg
        className="qr-svg"
        viewBox={`0 0 ${String(size)} ${String(size)}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label={`QR code to open ${machineId} on your phone`}
      >
        <rect className="qr-bg" width={size} height={size} />
        <path className="qr-fg" d={buildQrPath(data)} />
      </svg>
      <figcaption className="qr-caption">
        <span className="qr-title">Scan on your phone</span>
        <a href={url}>{url}</a>
      </figcaption>
    </figure>
  );
}
