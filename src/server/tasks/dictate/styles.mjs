const chat = { tone: "spoken", period: "omit", list: "none", compression: "keep", code: "off" };
function preset(id, name, changes) {
  return { id, name, preset: true, options: { ...chat, ...changes }, extra: "" };
}
export const presets = [
  preset("chat", "聊天", {}),
  preset("formal", "正式书面", { tone: "written", period: "keep", list: "numbered" }),
  preset("notes", "笔记 / 要点", { list: "points", compression: "summarize" }),
  preset("tech", "技术语境", { period: "keep", list: "numbered", code: "on" }),
];

const instructions = {
  tone: {
    spoken:
      "语气和用词照他的来，口语词（咱们、啥、呀、哈）、语气词结尾（吧、呢、啦）和粗口都原样保留，不要改得更书面。",
    written:
      '把口语收成书面语：咱们写成我们，啥写成什么，去掉"呀""啦""哈"这类语气词和粗口；用完整的句子，意思不变、不加客套话。',
  },
  period: {
    omit: "每一段和每个列表项的末尾都不加句号；问号、感叹号照常保留。",
    keep: "每句都有完整的标点，末尾的句号保留。",
  },
  list: {
    none: "不用编号列表或项目符号，几件事用逗号或分段说开就行。",
    numbered:
      '说到两件以上要做的事、几个步骤、几点要求或几个问题时，拆成编号列表（用“先……然后……”串起来的也算）：先用一句以冒号结尾的话引出，每项单独一行，以"1. ""2. "取代口头序号，列表前后各空一行。',
    points:
      '默认写成要点，每项单独一行，以"- "开头，项与项之间不空行，有先后顺序的步骤用"1. ""2. "，有明显主题时写成“主题：内容”，分组时组与组之间空一行，只有一件事时就写一行，不用列表符号。',
  },
  compression: {
    keep: "不压缩、不概括，只删口头禅等口语冗余。",
    summarize: "可以概括和压缩措辞，去掉寒暄、铺垫和重复，只留结论、事实和要做的事，不加他没说的信息。",
  },
  code: {
    off: "代码标识符不加反引号。",
    on: "英文术语、库名、函数名、命令照原样写英文，能确定是文件名、路径、命令、函数名、变量名、配置项、分支名等代码标识符时用反引号包起来，普通英文词不包。",
  },
};

export function styleDraft({ options = chat, extra = "" }) {
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new Error("无效的风格选项");
  for (const [key, value] of Object.entries(options)) {
    if (!Object.hasOwn(instructions, key) || typeof value !== "string" || !Object.hasOwn(instructions[key], value))
      throw new Error("无效的风格选项");
  }
  if (typeof extra !== "string" || [...extra].length > 300) throw new Error("补充要求不能超过 300 字");
  return { options: { ...chat, ...options }, extra: extra.trim() };
}

export function styleBlock({ options, extra }) {
  const lines = Object.entries(instructions)
    .map(([key, values]) => `- ${values[options[key]]}`)
    .join("\n");
  return extra ? `${lines}\n另外，用户还要求：${extra}` : lines;
}
