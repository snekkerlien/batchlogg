"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { deleteAdminUser } from "./actions";
import ConfirmDialog from "@/app/components/ConfirmDialog";
import * as ui from "@/app/admin/styles";

export default function DeleteUserButton({
  userId,
  username,
  redirectTo = "/admin/users",
}: {
  userId: string;
  username: string;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleDelete() {
    if (pending) return false;

    setPending(true);
    setError(null);
    try {
      await deleteAdminUser(userId);
      router.push(redirectTo);
      router.refresh();
      return true;
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete user",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mt-10">
      <h2 className="mb-1 text-lg font-semibold text-red-300">Delete account</h2>
      <p className="mb-3 text-sm text-white/60">Removes the user and everything they have saved. This cannot be undone.</p>
      <button
        type="button"
        onClick={() => setConfirmOpen(true)}
        disabled={pending}
        className={ui.dangerButton}
      >
        {pending ? "Deleting user..." : "Delete User"}
      </button>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={confirmOpen}
        title={`Delete ${username}?`}
        message={`Permanently delete ${username} and all of their data? This also removes their Supabase Auth account and cannot be undone.`}
        confirmLabel="Delete user"
        onConfirm={handleDelete}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
