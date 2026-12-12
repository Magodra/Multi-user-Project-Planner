/** The signed-in user's name at the top of a page: opens their own user dialog. */
import { useState } from "react";
import type { PublicUser } from "@planning/shared";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { UserAvatar } from "./UserAvatar";
import { UserDialog } from "./UserDialog";

export function ProfileButton({ onSaved }: { onSaved?(user: PublicUser): void }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState<PublicUser | null>(null);
  if (!user) return null;
  // Edit the stored user: an administrator may have changed it since sign-in.
  // If it cannot be read, the dialog still opens and saving reports the error.
  const open = () => void api.auth.me().then(setEditing, () => setEditing(user));
  return (
    <>
      <button type="button" className="pp-profile" title="Edit your profile" onClick={open}>
        <UserAvatar name={user.displayName} picture={user.picture} />
        {user.displayName}
      </button>
      {editing && (
        <UserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setEditing(null);
            onSaved?.(saved);
          }}
        />
      )}
    </>
  );
}
