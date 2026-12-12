/** A user's picture, or their initials. Decorative: the name is always shown beside it. */
import { initials } from "./userPicture";

export function UserAvatar({
  name,
  picture,
  large = false,
}: {
  name: string;
  picture: string | null | undefined;
  large?: boolean;
}) {
  return (
    <span className={`pp-avatar${large ? " pp-avatar-large" : ""}`} aria-hidden>
      {picture ? <img src={picture} alt="" /> : initials(name)}
    </span>
  );
}
