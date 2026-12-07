import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/supabaseServerFinal";
import { hasPermission, normalizeMembershipRole } from "@/lib/auth/permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getAdminAccess(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  userId: string
) {
  const { data: profile, error } = await serviceRole
    .from("profiles")
    .select("membership_status")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return hasPermission(
    normalizeMembershipRole(profile?.membership_status),
    "manage_users"
  );
}

async function isBlocked(
  serviceRole: ReturnType<typeof supabaseServer>["serviceRole"],
  firstUserId: string,
  secondUserId: string
) {
  const { data, error } = await serviceRole
    .from("community_blocks")
    .select("id")
    .or(
      `and(blocker_id.eq.${firstUserId},blocked_id.eq.${secondUserId}),and(blocker_id.eq.${secondUserId},blocked_id.eq.${firstUserId})`
    );
  if (error) throw error;
  return Boolean(data?.length);
}

async function respondToError(error: unknown, fallback: string) {
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let isAdmin: boolean;
  try {
    isAdmin = await getAdminAccess(serviceRole, user.id);
  } catch (error) {
    return respondToError(error, "Could not verify support access");
  }

  const conversationId = request.nextUrl.searchParams.get("conversation_id");
  if (conversationId) {
    if (!UUID_PATTERN.test(conversationId)) {
      return NextResponse.json({ error: "Invalid support conversation" }, { status: 400 });
    }
    const { data: conversation, error: conversationError } = await serviceRole
      .from("feedback_conversations")
      .select("id, feedback_id, user_id, closed_at")
      .eq("id", conversationId)
      .maybeSingle();
    if (conversationError) {
      return respondToError(conversationError, "Could not load support conversation");
    }
    if (!conversation || (!isAdmin && conversation.user_id !== user.id)) {
      return NextResponse.json({ error: "Support conversation not found" }, { status: 404 });
    }

    try {
      if (await isBlocked(serviceRole, user.id, conversation.user_id)) {
        return NextResponse.json({ error: "This support conversation is unavailable" }, { status: 403 });
      }
    } catch (error) {
      return respondToError(error, "Could not verify support conversation access");
    }

    const { data: feedback, error: feedbackError } = await serviceRole
      .from("feedback")
      .select("id, category, message, created_at, username")
      .eq("id", conversation.feedback_id)
      .neq("category", "ban_appeal")
      .maybeSingle();
    if (feedbackError) {
      return respondToError(feedbackError, "Could not load feedback context");
    }
    if (!feedback) {
      return NextResponse.json({ error: "Feedback thread not found" }, { status: 404 });
    }

    const before = request.nextUrl.searchParams.get("before");
    if (before && !Number.isFinite(new Date(before).getTime())) {
      return NextResponse.json({ error: "Invalid message cursor" }, { status: 400 });
    }

    let messagesQuery = serviceRole
      .from("feedback_messages")
      .select("id, sender_id, body, created_at, read_at")
      .eq("conversation_id", conversation.id)
      .order("created_at", { ascending: false })
      .limit(101);
    if (before) messagesQuery = messagesQuery.lt("created_at", before);
    const { data: messages, error: messagesError } = await messagesQuery;
    if (messagesError) {
      return respondToError(messagesError, "Could not load support messages");
    }

    const hasMore = (messages ?? []).length > 100;
    const pageMessages = (messages ?? []).slice(0, 100);
    const unreadMessages = pageMessages
      .filter((message) => message.sender_id !== user.id && !message.read_at)
      .map((message) => message.id);
    if (unreadMessages.length > 0) {
      const { error: readError } = await serviceRole
        .from("feedback_messages")
        .update({ read_at: new Date().toISOString() })
        .in("id", unreadMessages);
      if (readError) {
        return respondToError(readError, "Could not mark support messages as read");
      }
    }

    return NextResponse.json({
      conversation: {
        id: conversation.id,
        feedbackId: feedback.id,
        feedbackCategory: feedback.category,
        feedbackMessage: feedback.message,
        feedbackCreatedAt: feedback.created_at,
        feedbackUsername: feedback.username,
        submitterId: conversation.user_id,
        viewerIsAdmin: isAdmin,
        closedAt: conversation.closed_at,
      },
      hasMore,
      messages: pageMessages.reverse().map((message) =>
        message.sender_id !== user.id && !message.read_at
          ? { ...message, read_at: new Date().toISOString() }
          : message
      ),
    });
  }

  let conversationQuery = serviceRole
    .from("feedback_conversations")
    .select("id, feedback_id, user_id, created_at, closed_at")
    .order("created_at", { ascending: false })
    .limit(500);
  if (!isAdmin) conversationQuery = conversationQuery.eq("user_id", user.id);

  const { data: conversations, error: conversationsError } = await conversationQuery;
  if (conversationsError) {
    return respondToError(conversationsError, "Could not load support inbox");
  }
  const rows = conversations ?? [];
  if (!rows.length) return NextResponse.json({ conversations: [] });

  const conversationIds = rows.map((conversation) => conversation.id);
  const feedbackIds = rows.map((conversation) => conversation.feedback_id);
  const [
    { data: feedbackRows, error: feedbackRowsError },
    { data: messageRows, error: messageRowsError },
  ] = await Promise.all([
    serviceRole
      .from("feedback")
      .select("id, category, message, username")
      .in("id", feedbackIds)
      .neq("category", "ban_appeal"),
    serviceRole
      .from("feedback_messages")
      .select("id, conversation_id, sender_id, body, created_at, read_at")
      .in("conversation_id", conversationIds)
      .order("created_at", { ascending: false })
      .limit(5000),
  ]);
  if (feedbackRowsError || messageRowsError) {
    return respondToError(
      feedbackRowsError || messageRowsError,
      "Could not load support inbox details"
    );
  }

  const feedbackById = new Map((feedbackRows ?? []).map((row) => [row.id, row]));
  const latestByConversation = new Map<string, (typeof messageRows)[number]>();
  const unreadByConversation = new Map<string, number>();
  for (const message of messageRows ?? []) {
    if (!latestByConversation.has(message.conversation_id)) {
      latestByConversation.set(message.conversation_id, message);
    }
    if (message.sender_id !== user.id && !message.read_at) {
      unreadByConversation.set(
        message.conversation_id,
        (unreadByConversation.get(message.conversation_id) ?? 0) + 1
      );
    }
  }

  const inbox = rows.flatMap((conversation) => {
    const feedback = feedbackById.get(conversation.feedback_id);
    const latest = latestByConversation.get(conversation.id);
    if (!feedback || (!latest && !conversation.closed_at)) return [];
    return [{
        id: conversation.id,
        feedbackCategory: feedback.category,
        feedbackPreview: feedback.message,
        feedbackUsername: isAdmin ? feedback.username : null,
        closedAt: conversation.closed_at,
        createdAt: conversation.created_at,
        latest: latest ? {
          id: latest.id,
          sender_id: latest.sender_id,
          body: latest.body,
          created_at: latest.created_at,
          read_at: latest.read_at,
        } : null,
        unreadCount: unreadByConversation.get(conversation.id) ?? 0,
    }];
  });
  inbox.sort((left, right) =>
    (right.latest?.created_at ?? right.createdAt).localeCompare(
      left.latest?.created_at ?? left.createdAt
    )
  );
  return NextResponse.json({ conversations: inbox });
}

export async function PATCH(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  try {
    if (!(await getAdminAccess(serviceRole, user.id))) {
      return NextResponse.json({ error: "Only administrators can change ticket status" }, { status: 403 });
    }
  } catch (error) {
    return respondToError(error, "Could not verify support access");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;
  if (
    typeof input.conversationId !== "string" ||
    !UUID_PATTERN.test(input.conversationId) ||
    typeof input.closed !== "boolean"
  ) {
    return NextResponse.json({ error: "Invalid ticket status" }, { status: 400 });
  }

  const { data: conversation, error: conversationError } = await serviceRole
    .from("feedback_conversations")
    .select("id, user_id")
    .eq("id", input.conversationId)
    .maybeSingle();
  if (conversationError) {
    return respondToError(conversationError, "Could not load support conversation");
  }
  if (!conversation) {
    return NextResponse.json({ error: "Support conversation not found" }, { status: 404 });
  }
  try {
    if (await isBlocked(serviceRole, user.id, conversation.user_id)) {
      return NextResponse.json({ error: "This support conversation is unavailable" }, { status: 403 });
    }
  } catch (error) {
    return respondToError(error, "Could not verify support conversation access");
  }

  const { data: updated, error: updateError } = await serviceRole
    .from("feedback_conversations")
    .update({ closed_at: input.closed ? new Date().toISOString() : null })
    .eq("id", conversation.id)
    .select("closed_at")
    .maybeSingle();
  if (updateError) return respondToError(updateError, "Could not update ticket status");
  if (!updated) {
    return NextResponse.json({ error: "Support conversation not found" }, { status: 404 });
  }
  return NextResponse.json({ closedAt: updated.closed_at });
}

export async function POST(request: NextRequest) {
  const { supabase, serviceRole } = supabaseServer();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }
  const input = body as Record<string, unknown>;

  let isAdmin: boolean;
  try {
    isAdmin = await getAdminAccess(serviceRole, user.id);
  } catch (error) {
    return respondToError(error, "Could not verify support access");
  }

  if (typeof input.feedbackId === "string") {
    if (!isAdmin || !UUID_PATTERN.test(input.feedbackId)) {
      return NextResponse.json({ error: "Only administrators can start support conversations" }, { status: 403 });
    }
    const { data: feedback, error: feedbackError } = await serviceRole
      .from("feedback")
      .select("id, user_id, category")
      .eq("id", input.feedbackId)
      .neq("category", "ban_appeal")
      .maybeSingle();
    if (feedbackError) {
      return respondToError(feedbackError, "Could not verify feedback");
    }
    if (!feedback?.user_id) {
      return NextResponse.json({ error: "Feedback submitter not found" }, { status: 404 });
    }

    try {
      if (await isBlocked(serviceRole, user.id, feedback.user_id)) {
        return NextResponse.json({ error: "This support conversation is unavailable" }, { status: 403 });
      }
    } catch (error) {
      return respondToError(error, "Could not verify support conversation access");
    }

    const { data: conversation, error: createError } = await serviceRole
      .from("feedback_conversations")
      .upsert(
        { feedback_id: feedback.id, user_id: feedback.user_id },
        { onConflict: "feedback_id" }
      )
      .select("id")
      .single();
    if (createError) {
      return respondToError(createError, "Could not start support conversation");
    }
    return NextResponse.json({ conversationId: conversation.id });
  }

  const conversationId = input.conversationId;
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (
    typeof conversationId !== "string" ||
    !UUID_PATTERN.test(conversationId) ||
    message.length < 1 ||
    message.length > 2000
  ) {
    return NextResponse.json(
      { error: "Choose a support thread and enter a message up to 2000 characters" },
      { status: 400 }
    );
  }

  const { data: conversation, error: conversationError } = await serviceRole
    .from("feedback_conversations")
    .select("id, user_id, closed_at")
    .eq("id", conversationId)
    .maybeSingle();
  if (conversationError) {
    return respondToError(conversationError, "Could not load support conversation");
  }
  if (!conversation || (!isAdmin && conversation.user_id !== user.id)) {
    return NextResponse.json({ error: "Support conversation not found" }, { status: 404 });
  }
  try {
    if (await isBlocked(serviceRole, user.id, conversation.user_id)) {
      return NextResponse.json({ error: "This support conversation is unavailable" }, { status: 403 });
    }
  } catch (error) {
    return respondToError(error, "Could not verify support conversation access");
  }
  if (conversation.closed_at) {
    return NextResponse.json({ error: "This ticket is closed." }, { status: 409 });
  }

  const { data: sent, error: sendError } = await serviceRole
    .from("feedback_messages")
    .insert({
      conversation_id: conversation.id,
      sender_id: user.id,
      body: message,
    })
    .select("id, sender_id, body, created_at, read_at")
    .single();
  if (sendError) {
    if (sendError.code === "P0001" && sendError.message === "Support conversation is closed") {
      return NextResponse.json({ error: "This ticket is closed." }, { status: 409 });
    }
    console.error("Could not send support message", sendError);
    const status = sendError.message.includes("rate limit") ? 429 : 500;
    return NextResponse.json(
      { error: status === 429 ? "You’re sending messages too quickly. Try again shortly." : "Could not send support message" },
      { status }
    );
  }

  return NextResponse.json({ message: sent });
}
