import type { ReactNode } from "react";
import { Mark } from "./frame";

/** The first screen of each portal: who it belongs to on one side, the login on the other. The road is drawn here, so nothing is loaded from elsewhere. */
export const Welcome = ({ look, brand, text, children }: { look: "school" | "guard" | "svc"; brand: string; text: string; children: ReactNode }) => (
  <div className={`welcome ${look}`}>
    <div className="poster">
      <div className="brand"><Mark text={brand} /><p>{brand}</p></div><p className="lead">{text}</p>
      <svg viewBox="0 0 600 360" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle className="sun" cx="430" cy="120" r="58" /><path className="far" d="M0 210q90-70 190-30t180-20 230 30v170H0z" /><path className="near" d="M0 260q140-60 300-20t300-20v140H0z" />
        <path className="road" d="M250 360C270 320 380 312 362 284 347 262 310 266 311 243h3c2 20 62 14 84 38 28 34-38 49-18 79z" /><path className="dash" d="M314 352c10-28 74-40 66-66-5-15-34-19-52-29" />
      </svg>
    </div>
    <main><div className="card">{children}</div></main>
  </div>
);
