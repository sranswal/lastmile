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
  "Can redistribution remove the procurement need for amoxicillin capsules at Hillcrest?",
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
        <p className="rounded-control border border-info/30 bg-info-bg p-3 text-sm text-info">
          Gemini is not configured here, so answers are deterministic summaries built from the same
          verified data.
        </p>
      ) : null}

      {log.length === 0 ? (
        <div className="flex items-center gap-4 rounded-panel border border-line bg-surface p-4 text-sm text-slate-600">
          <AskIllustration className="w-28 shrink-0" />
          <p>
            Ask about shortages, forecasts, rejected donors, expiring stock, or what to order.
            Answers come from the same records and calculations as the other pages, scoped to your
            workspace and role, and say which source produced them. Follow-up questions remember the
            facility and medicine you asked about.
          </p>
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
                <p className="mt-2 flex flex-wrap gap-x-3 text-xs">
                  <span className="text-slate-600">Records:</span>
                  {e.answer.links.slice(0, 8).map((l) => (
                    <Link key={l.href} href={l.href} className="text-forest-800 underline">
                      {l.label}
                    </Link>
                  ))}
                </p>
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
