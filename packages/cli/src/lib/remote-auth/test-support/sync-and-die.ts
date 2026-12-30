/**
 * Child process for the interruption tests: run one sync of the book in
 * argv[2] and SIGKILL itself at the moment named in argv[3], as a crash, a
 * power cut or the task manager would. argv[4], if any: the author's choices.
 */
import git from "isomorphic-git";

import { syncProject } from "../sync.ts";

const [, , projectDir, moment, choices] = process.argv;
const die = () => process.kill(process.pid, "SIGKILL");
const api = git as unknown as Record<string, (o: Record<string, unknown>) => Promise<unknown>>;
const { checkout, writeRef } = api;

if (moment === "before-files") api.checkout = async () => die();
if (moment === "after-files") {
  api.checkout = async (o) => {
    await checkout!(o);
    die();
  };
}
if (moment === "after-draft-moved") {
  api.writeRef = async (o) => {
    await writeRef!(o);
    if (o.ref === "refs/heads/main") die();
  };
}
await syncProject({ projectDir: projectDir!, ...(choices ? { choices: JSON.parse(choices) } : {}) });
