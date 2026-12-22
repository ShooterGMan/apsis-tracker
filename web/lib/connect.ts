import { version } from "./connect.json";
import { appUrl } from "./env";
import { accountHint } from "./tokens";

/** The last part tells the command which account it was copied from; see accountHint. */
export const connectCommand = (uid: string) => `npx -y "${appUrl()}/connect.tgz?v=${version}" ${appUrl()} ${accountHint(uid)}`;
