/** Renders assistant and summary prose with Markdown, tables, code, and locally bundled KaTeX. */

/// <reference lib="es2022.intl" />

import { createMathPlugin } from "@streamdown/math";
import type { ReactNode } from "react";
import { type Components, Streamdown } from "streamdown";

import { normalizeMathDelimiters } from "../lib/markdown-math.ts";

import "katex/dist/katex.min.css";

const plugins = { math: createMathPlugin({ singleDollarTextMath: true }) };
const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });

// "Making mirrors (14:15–18:46)" → "Making mirrors" and "14:15–18:46". Keep formatted headings intact.
function heading(children: ReactNode) {
  if (typeof children !== "string") return children;
  const match =
    /^(.+?)\s+\((((?:\d+:)?\d{1,3}:[0-5]\d)(?:\s*[–—-]\s*(?:\d+:)?\d{1,3}:[0-5]\d)?)\)$/.exec(
      children,
    );
  if (!match) return children;
  return (
    <>
      <span>{match[1]}</span>
      <span className="heading-time" data-start-time={match[3]}>
        {match[2]}
      </span>
    </>
  );
}

const components: Components = {
  h1: ({ children }) => <h1>{heading(children)}</h1>,
  h2: ({ children }) => <h2>{heading(children)}</h2>,
  h3: ({ children }) => <h3>{heading(children)}</h3>,
  // Give dense, plain prose reading breaks without splitting formatted Markdown or changing the stored answer.
  p({ children }) {
    if (typeof children !== "string" || children.length < 300) return <p>{children}</p>;
    const paragraphs: string[] = [];
    let paragraph = "";
    for (const { segment } of sentences.segment(children)) {
      if (paragraph.length >= 100 && paragraph.length + segment.length > 260) {
        paragraphs.push(paragraph);
        paragraph = "";
      }
      paragraph += segment;
    }
    paragraphs.push(paragraph);
    return (
      <>
        {paragraphs.map((text, index) => (
          <p key={index}>{text}</p>
        ))}
      </>
    );
  },
};

export function Markdown({ children }: { children: string }) {
  return (
    <Streamdown
      mode="static"
      plugins={plugins}
      components={components}
      controls={false}
      className="chat-markdown"
    >
      {normalizeMathDelimiters(children)}
    </Streamdown>
  );
}
