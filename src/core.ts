import { parseCommand } from "./command.ts";
import { fetchConfig } from "./config.ts";
import { splitEventPayload } from "./event-payload.ts";
import { addLink, collectLinkedIds, getUserId, setUserId } from "./identity.ts";
import { cookieScope } from "./cookies.ts";
import { createLogger } from "./logger.ts";
import type { Logger } from "./logger.ts";
import { installPageViewHooks } from "./pageview.ts";
import { ensureSession, getSessionId, getSourceFields } from "./session.ts";
import { Transport } from "./transport.ts";
import type {
  Command,
  EventName,
  InitOptions,
  PixelConfig,
  PixelEvent,
  PixelToken,
  ResolvedOptions,
} from "./types.ts";
import { resolveOptions } from "./types.ts";
import { withoutPalitraParam } from "./url.ts";
import { getPalitraId } from "./visitor.ts";

interface State {
  options: ResolvedOptions;
  scope: string;
  logger: Logger;
  transport: Transport;
  config: PixelConfig;
}

export function createDispatcher(): (args: unknown[]) => void {
  let state: State | null = null;
  let initializing = false;
  let buffered: Command[] = [];

  function handle(args: unknown[]): void {
    const result = parseCommand(args);
    if (!result.ok) {
      state?.logger.warn(`[palitra] ${result.reason}`);
      return;
    }
    dispatch(result.command);
  }

  function dispatch(command: Command): void {
    if (command.t === "init") {
      if (state !== null || initializing) {
        state?.logger.warn("[palitra] init called more than once — ignoring");
        return;
      }
      runInit(command.token, command.options).catch((err) => {
        initializing = false;
        createLogger(command.options.debug ?? false).warn("[palitra] init failed:", err);
      });
      return;
    }
    if (state === null) {
      if (initializing) buffered.push(command);
      return;
    }
    run(command, state);
  }

  async function runInit(token: PixelToken, opts: InitOptions): Promise<void> {
    initializing = true;
    const options: ResolvedOptions = resolveOptions(opts);
    const logger = createLogger(options.debug);
    const scope = cookieScope(token);
    ensureSession(document.referrer, scope);
    const result = await fetchConfig(options.endpoint, token, logger);
    if (result.kind === "stopped") {
      buffered = [];
      initializing = false;
      return;
    }
    const transport = new Transport({ endpoint: options.endpoint, token, logger });
    state = { options, scope, logger, transport, config: result.config };

    if (options.autoPageView) {
      installPageViewHooks(() => {
        if (state) run({ t: "event", name: "page_view" as EventName }, state);
      });
      run({ t: "event", name: "page_view" as EventName }, state);
    }

    const pending = buffered;
    buffered = [];
    initializing = false;
    for (const cmd of pending) {
      run(cmd, state);
    }

    window.addEventListener("pagehide", () => transport.flushOnUnload());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        transport.flushOnUnload();
      }
    });
  }

  function run(command: Command, current: State): void {
    switch (command.t) {
      case "init":
        current.logger.warn("[palitra] init called more than once — ignoring");
        return;
      case "identify":
        setUserId(command.userId);
        return;
      case "link":
        addLink(command.idType, command.idValue);
        return;
      case "event":
        emit(command.name, command.props, current).catch((err) => {
          current.logger.warn("[palitra] emit failed:", err);
        });
        return;
    }
  }

  function emit(
    name: EventName,
    props: Record<string, unknown> | undefined,
    current: State,
  ): Promise<void> {
    ensureSession(document.referrer, current.scope);
    const linked = collectLinkedIds(current.config);
    const sessionId = getSessionId(current.scope);
    const userId = getUserId();
    const referrer = document.referrer || undefined;
    const { fields, items, properties } = splitEventPayload(props);
    if (props?.["items"] !== undefined && !Array.isArray(props["items"])) {
      current.logger.warn("[palitra] event 'items' must be an array — routing it into properties");
    }
    const event: PixelEvent = {
      event: name,
      url: withoutPalitraParam(location.href),
      palitra_id: getPalitraId(current.scope),
      ...(sessionId !== undefined ? { session_id: sessionId } : {}),
      ...(userId ? { user_id: userId } : {}),
      ...(referrer !== undefined ? { referrer } : {}),
      ...getSourceFields(current.scope),
      ...(linked.length > 0 ? { linked_ids: linked } : {}),
      ...fields,
      ...(items !== undefined ? { items } : {}),
      ...(properties !== undefined ? { properties } : {}),
    };
    return current.transport.send(event);
  }

  return handle;
}
