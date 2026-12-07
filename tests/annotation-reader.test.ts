import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  decodePbtxtString,
  parseAnnotationTitle,
  readLocalAnnotationTitle,
} from "../src/server/annotation-reader.js";
import { SessionManager } from "../src/server/session-manager.js";
import { planner, tempDirectory, writeTranscript } from "./fixtures.js";

describe("local Antigravity annotation .pbtxt reader", () => {
  it("parses ASCII titles and protobuf UTF-8 octal/unicode escapes", () => {
    expect(
      parseAnnotationTitle(
        'title:"Antigravity Context Pane Plugin Development"  last_user_view_time:{seconds:1796658095}',
      ),
    ).toBe("Antigravity Context Pane Plugin Development");

    // "中文" in UTF-8 octal bytes: \344\270\255 \346\226\207
    expect(decodePbtxtString('\\344\\270\\255\\346\\226\\207 \\"Title\\"')).toBe('中文 "Title"');
    expect(parseAnnotationTitle('title:"\\344\\270\\255\\346\\226\\207\\u6807\\u9898"')).toBe(
      "中文标题",
    );
    expect(parseAnnotationTitle("archived:false  last_user_view_time:{seconds:1}")).toBeNull();
  });

  it("reads real conversation titles from sibling annotations/*.pbtxt and lets local alias override", async () => {
    const root = tempDirectory();
    const brainDir = join(root, "brain");
    const dataDir = join(root, "data");
    const annotationsDir = join(root, "annotations");
    mkdirSync(annotationsDir, { recursive: true });

    const convId = "151e96a4-test";
    writeTranscript(brainDir, convId, [
      { type: "USER_INPUT", content: "<USER_REQUEST>Very long first user sentence</USER_REQUEST>" },
      planner(),
    ]);
    writeFileSync(
      join(annotationsDir, `${convId}.pbtxt`),
      'title:"Antigravity Context Pane Plugin Development"  last_user_view_time:{seconds:1}\n',
    );

    expect(readLocalAnnotationTitle(brainDir, convId)).toBe(
      "Antigravity Context Pane Plugin Development",
    );

    const manager = new SessionManager({ brainDir, dataDir });
    const initial = await manager.getSnapshot();
    expect(initial.activeSession).toMatchObject({
      conversationId: convId,
      title: "Antigravity Context Pane Plugin Development",
      titleSource: "annotation",
    });

    const renamed = await manager.renameConversation(convId, "Custom Local Name");
    expect(renamed.snapshot.activeSession).toMatchObject({
      title: "Custom Local Name",
      titleSource: "alias",
    });

    const reset = await manager.renameConversation(convId, "");
    expect(reset.snapshot.activeSession).toMatchObject({
      title: "Antigravity Context Pane Plugin Development",
      titleSource: "annotation",
    });
  });
});
