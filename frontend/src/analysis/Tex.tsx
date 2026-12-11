import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/** KaTeX (bundled, offline). Expressions come from the backend's generated calculation steps. */
export function Tex({ children, block }: { children: string; block?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(children, { displayMode: !!block, throwOnError: false, strict: "ignore", output: "htmlAndMathml" });
    } catch {
      return children;
    }
  }, [children, block]);
  return <span className={block ? "tex tex--block" : "tex"} dangerouslySetInnerHTML={{ __html: html }} />;
}
