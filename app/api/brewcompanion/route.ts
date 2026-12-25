import { NextResponse } from "next/server";
import { parseChatRequest } from "@/lib/BCLLM/chatRequest";
import { BREWCOMPANION_ENABLED } from "@/lib/BCLLM/enabled";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ANSWER_TOKENS = 1500;
const TIMEOUT_MS = 45_000;

function unavailable(message: string, error: unknown) {
  console.error(message, error);
  return NextResponse.json(
    { error: "BrewCompanion is unavailable right now. Please try again." },
    { status: 503 }
  );
}

export async function POST(request: Request) {
  if (!BREWCOMPANION_ENABLED) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to use BrewCompanion." }, { status: 401 });

  const messages = parseChatRequest(await request.json().catch(() => null));
  if (!messages) {
    return NextResponse.json({ error: "Write a message of up to 2000 characters." }, { status: 400 });
  }

  // Every answer costs money, so nothing is sent when the limit can't be checked.
  const { data: allowed, error: limitError } = await serviceRole.rpc("use_brewcompanion", {
    p_user_id: user.id,
  });
  if (limitError) return unavailable("Could not check the BrewCompanion limit", limitError);
  if (allowed !== true) {
    return NextResponse.json(
      { error: "You have reached the limit for BrewCompanion. Please try again later." },
      { status: 429 }
    );
  }

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        "HTTP-Referer":
          process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://batchlogg.com",
        "X-Title": "BrewCompanion",
      },
      body: JSON.stringify({
        model: "nvidia/nemotron-3.5-lightning",
        messages: [
          {
            role: "system",
            content:
              "Du er BrewCompanion, en bryggeassistent som hjelper med mjød, batchlogg og prosess.",
          },
          ...messages,
        ],
        temperature: 0.7,
        max_tokens: MAX_ANSWER_TOKENS,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return unavailable("BrewCompanion request failed", response.status);
    const data = await response.json();
    const answer = data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) {
      return unavailable("BrewCompanion gave no answer", data?.choices?.[0]?.finish_reason);
    }
    return NextResponse.json({ answer });
  } catch (error) {
    return unavailable("BrewCompanion request failed", error);
  }
}
