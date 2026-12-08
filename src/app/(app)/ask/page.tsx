import { AskPanel } from "@/components/ask/ask-panel";
import { geminiConfig } from "@/server/ai/gemini";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ask Lastmile" };

export default async function AskPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  return (
    <>
      <header className="mb-4">
        <h1 className="font-display text-2xl font-bold text-forest-900">Ask Lastmile</h1>
        <p className="text-sm text-slate-600">
          Questions about the network, answered from verified forecasts, transfers, and orders
        </p>
      </header>
      <AskPanel configured={geminiConfig() !== null} initialQuestion={(q ?? "").slice(0, 300)} />
    </>
  );
}
