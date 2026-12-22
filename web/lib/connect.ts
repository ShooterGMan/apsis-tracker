import { version } from "./connect.json";
import { appUrl } from "./env";

export const connectCommand = () => `npx -y "${appUrl()}/connect.tgz?v=${version}" ${appUrl()}`;
