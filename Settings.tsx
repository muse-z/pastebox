// The settings window: what is too much for the panel's menus (the AI tool and its prompts, the history's rules).
import { Scroll, Text, View, signal } from "nsh";
import { Input, Radio, RadioGroup, Switch } from "nsh/base";
import { Application } from "nsh/desktop";
import type { JSX } from "nsh/types";
import {
  CUSTOM,
  PROVIDERS,
  type Provider,
  STYLES,
  allCommands,
  chosenProvider,
  defaultPrompt,
  findTools,
  isInstalled,
  lookups,
  polishWithSettings,
  splitCommand,
} from "./ai";
import { openAccessibilitySettings } from "./paste";
import { type Settings, prune, saveSettings, settings, unignoreApp } from "./store";

type Section = "general" | "history" | "ai";
const SECTIONS: { key: Section; label: string }[] = [
  { key: "general", label: "通用" },
  { key: "history", label: "记录" },
  { key: "ai", label: "AI 润色" },
];

export const settingsOpen = signal(false);
const section = signal<Section>("general");

/** Opens the settings window, at a section when given; the AI tools are looked up again as it opens. */
export function openSettings(to?: Section): void {
  if (to) section.set(to);
  settingsOpen.set(true);
  void findTools(allCommands(), true);
}

/** Whether the system opens PasteBox at login, as it says (read at start and after each change). */
export const atLogin = signal(false);

export function toggleLaunchAtLogin(): void {
  Application.setLaunchAtLogin(!atLogin())
    .then(() => Application.launchAtLogin())
    .then((now) => atLogin.set(now))
    .catch((e) => console.warn("PasteBox: could not change launch at login", e));
}

const OPEN_STATES: { key: Settings["openState"]; label: string }[] = [
  { key: "keep", label: "保持上次的状态" },
  { key: "resetOnNew", label: "有新内容时回到顶部" },
  { key: "reset", label: "每次都回到顶部" },
];
const RETENTIONS: { key: number; label: string }[] = [
  { key: 0, label: "不清理" },
  { key: 1, label: "1 天" },
  { key: 7, label: "1 周" },
  { key: 30, label: "1 个月" },
  { key: 90, label: "3 个月" },
];
const VIEWS: { key: Settings["view"]; label: string }[] = [
  { key: "compact", label: "简洁列表" },
  { key: "rich", label: "丰富列表" },
  { key: "grid", label: "网格" },
];
const OPACITIES: { key: number; label: string }[] = [1, 0.9, 0.8, 0.7, 0.6].map((o) => ({
  key: o,
  label: o === 1 ? "不透明" : `${Math.round(o * 100)}%`,
}));

// ---- Controls ----

function Toggle(props: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <Switch
      checked={props.checked}
      onChange={(e) => props.onChange(e.checked)}
      accessibilityLabel={props.label}
      trackClass="w-[34px] h-5 rounded-full p-0.5 bg-tertiary/60 checked:bg-primary"
      thumbClass="w-4 h-4 rounded-full bg-card shadow-sm checked:translate-x-[14px]"
    />
  );
}

/** One of a few options, as a row of pills. */
function Choice<T>(props: { options: { key: T; label: string }[]; value: T; onChange: (key: T) => void; label: string }) {
  return (
    <RadioGroup accessibilityLabel={props.label} class="flex-row flex-wrap gap-1.5">
      {props.options.map((o) => (
        <Radio
          checked={props.value === o.key}
          onChange={(e) => e.checked && props.onChange(o.key)}
          class="group h-7 justify-center rounded-full px-3 bg-background hover:bg-accent checked:bg-primary"
        >
          <Text class="text-[13px] leading-[18px] text-foreground group-checked:text-primary-foreground">{o.label}</Text>
        </Radio>
      ))}
    </RadioGroup>
  );
}

function SmallButton(props: { label: string; onPress: () => void; primary?: boolean; disabled?: boolean; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      disabled={props.disabled}
      onPress={props.onPress}
      class={
        props.primary
          ? "h-7 justify-center rounded-full px-3.5 bg-primary disabled:opacity-40"
          : "h-7 justify-center rounded-full px-3 bg-background hover:bg-accent disabled:opacity-40"
      }
    >
      <Text class={props.primary ? "text-[13px] leading-[18px] text-primary-foreground" : "text-[13px] leading-[18px] text-foreground"}>
        {props.label}
      </Text>
    </View>
  );
}

/** A setting: its name and what it does on the left, its control on the right (or below, when it is wide). */
function Item(props: { title: string; detail?: string; below?: boolean; children?: JSX.Element }) {
  return (
    <View class={props.below ? "px-4 py-3 gap-2.5" : "flex-row items-center gap-4 px-4 py-3 min-h-[52px]"}>
      <View class={props.below ? "gap-0.5" : "flex-1 gap-0.5"}>
        <Text class="text-sm leading-5 text-foreground">{props.title}</Text>
        {props.detail ? <Text class="text-xs leading-[18px] text-muted-foreground">{props.detail}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

/** Settings that belong together, on one card, with a line between them. */
function Group(props: { title?: string; action?: JSX.Element; items: JSX.Element[] }) {
  return (
    <View class="gap-2">
      {props.title ? (
        <View class="flex-row items-center px-1 h-7">
          <Text class="flex-1 text-[13px] leading-[18px] font-semibold text-muted-foreground">{props.title}</Text>
          {props.action}
        </View>
      ) : null}
      <View class="rounded-xl border border-border bg-card">
        {props.items.flatMap((item, i) => (i === 0 ? [item] : [<View class="h-px mx-4 bg-border" />, item]))}
      </View>
    </View>
  );
}

// ---- Sections ----

function General() {
  return (
    <View class="gap-6">
      <Group
        items={[
          <Item title="选择后自动粘贴" detail="需要辅助功能权限；没有权限时只复制">
            <Toggle label="选择后自动粘贴" checked={settings().autoPaste} onChange={(on) => saveSettings({ autoPaste: on })} />
          </Item>,
          <Item title="默认以纯文本粘贴" detail="去掉格式；⌥↩ 用另一种方式粘贴">
            <Toggle label="默认以纯文本粘贴" checked={settings().pastePlain} onChange={(on) => saveSettings({ pastePlain: on })} />
          </Item>,
          <Item title="粘贴后移到最前" detail="用过的内容回到「全部」的第一位；收藏夹里的顺序不变">
            <Toggle
              label="粘贴后移到最前"
              checked={settings().moveUsedToTop}
              onChange={(on) => saveSettings({ moveUsedToTop: on })}
            />
          </Item>,
          <Item title="开机时启动">
            <Toggle label="开机时启动" checked={atLogin()} onChange={toggleLaunchAtLogin} />
          </Item>,
          <Item title="辅助功能权限" detail="自动粘贴要用到它">
            <SmallButton label="打开系统设置…" onPress={() => void openAccessibilitySettings()} />
          </Item>,
        ]}
      />
      <Group
        title="面板"
        items={[
          <Item title="打开面板时" below>
            <Choice label="打开面板时" options={OPEN_STATES} value={settings().openState} onChange={(k) => saveSettings({ openState: k })} />
          </Item>,
          <Item title="视图" below>
            <Choice label="视图" options={VIEWS} value={settings().view} onChange={(k) => saveSettings({ view: k })} />
          </Item>,
          <Item title="透明度" below>
            <Choice
              label="透明度"
              options={OPACITIES}
              value={OPACITIES.find((o) => Math.abs(o.key - settings().opacity) < 0.01)?.key ?? 1}
              onChange={(k) => saveSettings({ opacity: k })}
            />
          </Item>,
          <Item title="显示快捷键提示" detail="面板底部；一个快捷键用熟了就不再提示">
            <Toggle label="显示快捷键提示" checked={settings().showHints} onChange={(on) => saveSettings({ showHints: on })} />
          </Item>,
          <Item title="从头再教一遍快捷键">
            <SmallButton label="重新开始" onPress={() => saveSettings({ showHints: true, hintUses: {} })} />
          </Item>,
        ]}
      />
    </View>
  );
}

function History() {
  return (
    <View class="gap-6">
      <Group
        items={[
          <Item title="暂停记录" detail="暂停时复制的内容不进历史（⌃⌥⌘P）">
            <Toggle label="暂停记录" checked={settings().paused} onChange={(on) => saveSettings({ paused: on })} />
          </Item>,
          <Item title="自动清理" detail="清理这么久没用过的；收藏和收藏夹里的一直保留" below>
            <Choice
              label="自动清理"
              options={RETENTIONS}
              value={settings().retentionDays}
              onChange={(k) => {
                saveSettings({ retentionDays: k });
                prune();
              }}
            />
          </Item>,
        ]}
      />
      <Group
        title="不记录的 App"
        items={
          settings().ignoredApps.length > 0
            ? settings().ignoredApps.map((a) => (
                <Item title={a.name}>
                  <SmallButton label="恢复记录" onPress={() => unignoreApp(a.id)} />
                </Item>
              ))
            : [<Item title="还没有" detail="在面板里右键一条记录，可以不再记录它的来源 App。密码管理器的内容本来就不记录。" />]
        }
      />
    </View>
  );
}

/** Whether the tool's command was found on this Mac (`undefined`: not looked up yet). */
function found(p: Provider): boolean | undefined {
  lookups();
  const command = splitCommand(settings().aiCommands[p.id] ?? p.template)[0];
  return command ? isInstalled(command) : false;
}

const SAMPLE = "那个事情你看下呗，挺急的，今天能弄完不";

function Ai() {
  const showAll = signal(false);
  const style = signal(Math.max(0, STYLES.findIndex((s) => s.id === settings().aiStyle)));
  const trial = signal<{ state: "running" | "done" | "error"; text: string } | null>(null);
  let stopTrial: (() => void) | undefined;
  const tryIt = () => {
    stopTrial?.();
    trial.set({ state: "running", text: "" });
    stopTrial = polishWithSettings(SAMPLE, style(), {
      text: (t) => trial.set({ state: "running", text: trial()!.text + t }),
      done: () => trial.set({ state: "done", text: trial()!.text.trim() }),
      error: (m) => trial.set({ state: "error", text: m }),
    });
  };

  const tools = () => {
    const all = [...PROVIDERS, { id: CUSTOM, name: "自定义命令", template: settings().aiCommands[CUSTOM] ?? "" } as Provider];
    const chosen = settings().aiProvider;
    return all.filter((p) => showAll() || p.id === chosen || p.id === CUSTOM || found(p));
  };
  const hidden = () => PROVIDERS.length + 1 - tools().length;

  const tool = () => chosenProvider();
  const isCustom = () => tool().id === CUSTOM;
  const command = () => settings().aiCommands[tool().id] ?? (isCustom() ? "" : tool().template);
  const changedCommand = () => !isCustom() && settings().aiCommands[tool().id] !== undefined;
  const setCommand = (text: string) => saveSettings({ aiCommands: { ...settings().aiCommands, [tool().id]: text } });
  const resetCommand = () => {
    const { [tool().id]: _, ...rest } = settings().aiCommands;
    saveSettings({ aiCommands: rest });
  };
  const setModel = (text: string) => {
    const { [tool().id]: _, ...rest } = settings().aiModels;
    saveSettings({ aiModels: text.trim() ? { ...rest, [tool().id]: text.trim() } : rest });
  };
  const styleId = () => STYLES[style()].id;
  const prompt = () => settings().aiPrompts[styleId()] ?? defaultPrompt(STYLES[style()]);
  const changedPrompt = () => settings().aiPrompts[styleId()] !== undefined;
  const setPrompt = (text: string) => saveSettings({ aiPrompts: { ...settings().aiPrompts, [styleId()]: text } });
  const resetPrompt = () => {
    const { [styleId()]: _, ...rest } = settings().aiPrompts;
    saveSettings({ aiPrompts: rest });
  };

  return (
    <View class="gap-6">
      <Text class="text-xs leading-[18px] text-muted-foreground">
        在面板里选中一条文字按 ⌘R，用本机已安装、已登录的 AI 工具改写它。内容会发给这个工具的服务商。
      </Text>
      <Group
        title="用哪个 AI"
        action={<SmallButton label="重新检测" onPress={() => void findTools(allCommands(), true)} />}
        items={[
          <RadioGroup accessibilityLabel="AI 工具" class="py-1.5">
            {tools().map((p) => (
              <Radio
                checked={settings().aiProvider === p.id}
                onChange={(e) => e.checked && saveSettings({ aiProvider: p.id })}
                class="group flex-row items-center gap-3 h-9 px-4 hover:bg-accent/50"
              >
                <View class="w-4 h-4 items-center justify-center rounded-full border-[1.5px] border-tertiary group-checked:border-primary">
                  <View class="w-2 h-2 rounded-full group-checked:bg-primary" />
                </View>
                <Text class="flex-1 text-sm leading-5 text-foreground">{p.name}</Text>
                <Text class={found(p) ? "text-xs leading-[18px] text-muted-foreground" : "text-xs leading-[18px] text-tertiary"}>
                  {p.id === CUSTOM ? "任意命令行" : found(p) === undefined ? "检测中…" : found(p) ? "已安装" : "未找到"}
                </Text>
              </Radio>
            ))}
            {hidden() > 0 || showAll() ? (
              <View role="button" onPress={() => showAll.set(!showAll())} class="h-9 justify-center px-4 hover:bg-accent/50">
                <Text class="text-[13px] leading-[18px] text-primary">
                  {showAll() ? "只显示已安装的" : `显示其他 ${hidden()} 个（本机未找到）`}
                </Text>
              </View>
            ) : null}
          </RadioGroup>,
        ]}
      />
      <Group
        title={`${tool().name} 的设置`}
        items={[
          <Item title="模型" detail={tool().models ? `留空用 ${tool().models![0]}` : "留空用工具自己的默认模型"} below>
            <Input
              testID="ai-model"
              autoCorrect={false}
              autoCapitalize="none"
              value={settings().aiModels[tool().id] ?? ""}
              placeholder={tool().models?.[0] ?? "比如 gpt-5、gemini-2.5-flash"}
              onChange={(e) => setModel(e.value)}
              class="h-8 rounded-lg px-3 bg-background text-[13px] text-foreground placeholder:text-muted-foreground"
            />
            {tool().models ? (
              <Choice label="常用模型" options={tool().models!.map((m) => ({ key: m, label: m }))} value={settings().aiModels[tool().id] ?? tool().models![0]} onChange={setModel} />
            ) : null}
          </Item>,
          <Item
            title="命令"
            detail="{system} 提示词 · {message} 原文 · {prompt} 两者合在一起 · {model} 模型；不写 {message} 和 {prompt} 时，原文从标准输入给它"
            below
          >
            <Input
              multiline
              testID="ai-command"
              autoCorrect={false}
              autoCapitalize="none"
              value={command()}
              placeholder="比如：ollama run qwen3"
              onChange={(e) => setCommand(e.value)}
              class="h-[76px] rounded-lg px-3 py-2 bg-background text-xs leading-[18px] font-mono text-foreground placeholder:text-muted-foreground"
            />
            {changedCommand() ? (
              <View class="flex-row">
                <SmallButton label="恢复默认命令" onPress={resetCommand} />
              </View>
            ) : null}
          </Item>,
        ]}
      />
      <Group
        title="提示词"
        items={[
          <View class="px-4 py-3 gap-2.5">
            <Choice label="风格" options={STYLES.map((s, i) => ({ key: i, label: s.label }))} value={style()} onChange={(i) => style.set(i)} />
            <Input
              multiline
              testID="ai-prompt"
              value={prompt()}
              onChange={(e) => setPrompt(e.value)}
              class="h-[210px] rounded-lg px-3 py-2 bg-background text-[13px] leading-5 text-foreground"
            />
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-xs leading-[18px] text-muted-foreground">
                {changedPrompt() ? "已修改；清空等于用默认的" : "默认提示词"}
              </Text>
              {changedPrompt() ? <SmallButton label="恢复默认" onPress={resetPrompt} /> : null}
            </View>
          </View>,
        ]}
      />
      <Group
        title="试一下"
        items={[
          <View class="px-4 py-3 gap-2.5">
            <Text class="text-xs leading-[18px] text-muted-foreground">用上面的设置和「{STYLES[style()].label}」改写：{SAMPLE}</Text>
            {trial() ? (
              <Text
                testID="ai-trial"
                class={trial()!.state === "error" ? "text-[13px] leading-5 text-destructive" : "text-[13px] leading-5 text-foreground"}
              >
                {trial()!.text || "改写中…"}
              </Text>
            ) : null}
            <View class="flex-row">
              <SmallButton testID="ai-try" primary label={trial()?.state === "running" ? "改写中…" : "试一下"} disabled={trial()?.state === "running"} onPress={tryIt} />
            </View>
          </View>,
        ]}
      />
    </View>
  );
}

export function SettingsView() {
  return (
    <View class="flex-1 flex-row bg-background">
      <View class="w-[176px] pt-[52px] px-3 gap-0.5" desktop={{ windowDrag: true }}>
        <RadioGroup accessibilityLabel="设置的分类" class="gap-0.5">
          {SECTIONS.map((s) => (
            <Radio
              checked={section() === s.key}
              onChange={(e) => e.checked && section.set(s.key)}
              class="group h-8 justify-center rounded-lg px-3 hover:bg-accent/60 checked:bg-accent"
            >
              <Text class="text-[13px] leading-[18px] text-muted-foreground group-checked:text-foreground group-checked:font-medium">{s.label}</Text>
            </Radio>
          ))}
        </RadioGroup>
      </View>
      <View class="flex-1 bg-card/40 border-l border-border">
        <View class="h-[52px] justify-end px-7 pb-1" desktop={{ windowDrag: true }}>
          <Text class="text-lg leading-6 font-semibold text-foreground">{SECTIONS.find((s) => s.key === section())!.label}</Text>
        </View>
        <Scroll testID="settings-scroll" class="flex-1" contentClass="px-7 pt-4 pb-8">
          {section() === "general" ? <General /> : section() === "history" ? <History /> : <Ai />}
        </Scroll>
      </View>
    </View>
  );
}
