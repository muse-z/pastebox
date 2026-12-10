import { open, test } from "nsh/test";

test("the settings window: sections, typing into the AI fields, trying a rewrite", async () => {
  const app = await open("./App.tsx");
  await app.reopen();
  // ⌘, in the panel (the gear's menu has 设置… too).
  await app.keyboard.press("mod+,");
  await app.waitFor("text:选择后自动粘贴");
  await app.press("text:记录");
  await app.waitFor("text:不记录的 App");
  await app.press("text:AI 润色");
  await app.waitFor("text:用哪个 AI");
  // Typed key by key: every key lands, so the field stays the same field as the settings change under it.
  await app.type("ai-model", "my-model-x1");
  await app.waitFor("text:my-model-x1");
  await app.type("ai-prompt", "（多一句）");
  await app.waitFor("text:已修改；清空等于用默认的");
  await app.press("text:恢复默认");
  await app.waitFor("text:默认提示词");
  // No processes in the test host: the trial says what went wrong instead of hanging.
  await app.press("ai-try");
  await app.waitFor("ai-trial");
});
