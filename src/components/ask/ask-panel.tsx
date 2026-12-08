"use client";

import { AskIllustration } from "@/components/brand/illustrations";
import Link from "next/link";
import { useState, useTransition } from "react";
import { askAction } from "@/app/actions/ask";
import type { AssistantAnswer } from "@/server/ai/assistant";

interface Exchange {
  question: string;
  answer: AssistantAnswer;
}

const SUGGESTIONS = [
  "Which facilities are most vulnerable today?",
  "Why is oxytocin expected to run out at Riverbend?",
  "Which facilities can safely supply oxytocin to Lakeside, and why were others rejected?",
  "What must be ordered urgently, and why?",
  "Which stock is likely to expire unused?",
];

export function AskPanel({
  configured,
  initialQuestion = "",
}: {
  configured: boolean;
  /** A question suggested by a link (for example from the guided tour); the user still sends it. */
  initialQuestion?: string;
}) {
  const [question, setQuestion] = useState(initialQuestion);
  const [log, setLog] = useState<Exchange[]>([]);
  const [pending, start] = useTransition();

  function ask(q: string) {
    const text = q.trim();
    if (!text) return;
    const history = log.slice(-3).flatMap((e) => [
      { role: "user" as const, text: e.question },
      { role: "model" as const, text: e.answer.answer },
    ]);
    start(async () => {
      const answer = await askAction({ question: text, history });
      setLog((l) => [...l, { question: text, answer }]);
      setQuestion("");
    });
  }

  return (
    <div className="space-y-4">
      {!configured ? (
        <p className="flex flex-wrap items-center gap-2 rounded-control border border-info/30 bg-info-bg px-3 py-2 text-sm text-info">
          <span className="rounded-full bg-info px-2 py-0.5 text-xs font-semibold text-white">
            Deterministic mode
          </span>
          Generative AI is not enabled on this deployment. Answers are summaries computed from
          LASTMILE&apos;s own figures.
        </p>
      ) : null}

      {log.length === 0 ? (
        <div className="flex items-center gap-4 rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          <AskIllustration className="w-28 shrink-0" />
          <div>
            <p className="font-semibold text-forest-900">
              Ask about shortages, donors, expiry, or what to order.
            </p>
            <p className="mt-1">
              Answers use the same figures as every page, scoped to your access, and link to the
              records. Follow-ups remember the facility and medicine.
            </p>
          </div>
        </div>
      ) : null}
      <ol className="space-y-4" aria-live="polite">
        {log.map((e, i) => (
          <li key={i} className="space-y-2">
            <p className="ml-auto w-fit max-w-prose rounded-panel bg-forest-900 px-3 py-2 text-sm text-white">
              {e.question}
            </p>
            <article
              className="max-w-prose rounded-panel border border-line bg-surface p-3 text-sm"
              aria-label="Answer"
            >
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                {e.answer.mode === "gemini"
                  ? `Gemini (${e.answer.model}) using LASTMILE data`
                  : "Deterministic summary"}
              </p>
              {e.answer.notice ? (
                <p className="mb-2 text-xs text-warning">{e.answer.notice}</p>
              ) : null}
              <div className="whitespace-pre-wrap">{e.answer.answer}</div>
              {e.answer.links.length > 0 ? (
                <div className="mt-3 border-t border-line pt-2">
                  <p className="text-xs font-semibold text-slate-600">Evidence</p>
                  <ul className="mt-1 flex flex-wrap gap-2 text-xs">
                    {e.answer.links.slice(0, 8).map((l) => (
                      <li key={l.href}>
                        <Link
                          href={l.href}
                          className="inline-block rounded-full border border-line bg-ivory px-2.5 py-1 font-semibold text-forest-800 hover:border-forest-700"
                        >
                          {l.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {e.answer.toolsUsed.length > 0 ? (
                <p className="mt-1 text-xs text-slate-600">
                  Checked: {[...new Set(e.answer.toolsUsed)].join(", ").replace(/_/g, " ")}
                </p>
              ) : null}
            </article>
          </li>
        ))}
      </ol>

      {log.length === 0 ? (
        <div>
          <p className="mb-2 text-sm text-slate-600">Try one of these:</p>
          <ul className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onClick={() => ask(s)}
                  disabled={pending}
                  className="rounded-control border border-line bg-surface px-3 py-1.5 text-left text-sm hover:bg-forest-100 disabled:opacity-60"
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label htmlFor="question" className="sr-only">
          Your question
        </label>
        <textarea
          id="question"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Ask about shortages, donors, expiry, or procurement"
          className="min-w-0 flex-1 rounded-control border border-line bg-white px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={pending || !question.trim()}
          className="rounded-control bg-forest-900 px-4 py-2 text-sm font-semibold text-white hover:bg-forest-800 disabled:opacity-60"
        >
          {pending ? "Checking records…" : "Ask"}
        </button>
      </form>
      <p className="text-xs text-slate-600">
        Answers explain LASTMILE records. The assistant cannot approve or change anything, and it is
        not clinical advice.
      </p>
    </div>
  );
}
