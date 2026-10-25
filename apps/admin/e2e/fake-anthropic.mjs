// A fake Claude API for the e2e run (ADR-0122 п. 9: CI never reaches the provider): the API image
// runs it on the run's network as `anthropic:8080`, and the API under test points the SDK there by
// `ANTHROPIC_BASE_URL`. `POST /v1/messages` streams a canned answer as the real API does; the answer
// depends on the question, the language of the instruction and the length of the conversation, so a
// spec sees that the API sends all three. Plain Node, no dependencies: it runs in the API image.
import { createServer } from "node:http";

const PORT = 8080;

/** The canned answer: Markdown with links in the form the instruction asks for. */
function answerOf(body) {
  const system = (body.system ?? []).map((part) => part.text).join("\n");
  const russian = system.includes("Write in Russian");
  const messages = body.messages ?? [];
  const question = String(messages.at(-1)?.content ?? "").toLowerCase();
  const earlier = (messages.length - 1) / 2;
  const lines = [];
  if (earlier > 0)
    lines.push(
      russian
        ? `С учётом предыдущих вопросов (${earlier}):`
        : `Taking your earlier questions (${earlier}) into account:`,
    );
  if (question.includes("template") || question.includes("шаблон")) {
    // A-4: an article of another role; the API removes the link for an observer.
    lines.push(
      russian
        ? "У вашей роли этого нет, обратитесь к администратору проекта. См. [Шаблон визита](help:project-admin/visit-template)."
        : "Your role cannot do this: ask a Project admin of the project. See [Visit template](help:project-admin/visit-template).",
    );
  } else if (question.includes("error") || question.includes("ошибк")) {
    lines.push(
      russian
        ? "Строки с ошибками не загружаются: исправьте файл и загрузите его снова. [Точки](help:project-admin/outlets)"
        : "Rows with errors are not imported: fix the file and import it again. [Outlets](help:project-admin/outlets)",
    );
  } else {
    // A-1: the steps of an article, a link to it and an invented address the API must remove.
    lines.push(
      russian
        ? "1. Откройте [Точки](help:project-admin/outlets).\n2. Нажмите **Импорт** и выберите файл. Подробнее — на [сайте](https://evil.example)."
        : "1. Open [Outlets](help:project-admin/outlets).\n2. Select **Import** and choose the file. More on [the site](https://evil.example).",
    );
  }
  return lines.join("\n\n");
}

function send(res, event, data) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const usage = { input_tokens: 100, output_tokens: 1, cache_read_input_tokens: 0 };

createServer((req, res) => {
  if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ type: "error", error: { type: "not_found_error", message: "no" } }));
    return;
  }
  let raw = "";
  req.on("data", (chunk) => {
    raw += chunk;
  });
  req.on("end", () => {
    const body = JSON.parse(raw);
    const text = answerOf(body);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    send(res, "message_start", {
      type: "message_start",
      message: {
        id: "msg_e2e",
        type: "message",
        role: "assistant",
        model: body.model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { ...usage, cache_creation_input_tokens: 0 },
      },
    });
    send(res, "content_block_start", {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    });
    // Pieces of a few characters: links come split, as from the model.
    for (let at = 0; at < text.length; at += 7)
      send(res, "content_block_delta", {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: text.slice(at, at + 7) },
      });
    send(res, "content_block_stop", { type: "content_block_stop", index: 0 });
    send(res, "message_delta", {
      type: "message_delta",
      delta: { stop_reason: "end_turn", stop_sequence: null },
      usage: { output_tokens: 50 },
    });
    send(res, "message_stop", { type: "message_stop" });
    res.end();
  });
}).listen(PORT, () => console.log(`fake anthropic listening on ${PORT}`));
