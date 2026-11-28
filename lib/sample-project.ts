import { ROOT_POSITION } from "@/lib/graph";
import type { BranchMindLanguage } from "@/lib/language";
import type { BranchType, ChatMessage, MindNode, NodePosition, Project } from "@/lib/types";

export const SAMPLE_PROJECT_ID = "sample-transformer-guide";

export const SAMPLE_NODE_IDS = {
  root: "sample-node-root",
  selfAttention: "sample-node-self-attention",
  multiHead: "sample-node-multi-head",
  positionalResidual: "sample-node-positional-residual",
  transformerVsRnn: "sample-node-transformer-vs-rnn",
  sqrtDk: "sample-node-sqrt-dk",
  kvCache: "sample-node-kv-cache",
} as const;

const SAMPLE_BRANCH_GAP_X = 470;
const SAMPLE_CONTINUE_GAP_Y = 440;
const SAMPLE_CREATED_AT = "2026-05-10T09:00:00.000Z";

type SampleNodeSeed = {
  id: string;
  parentId: string | null;
  branchType: BranchType;
  children: string[];
  position: NodePosition;
  title: string;
  summary: string;
  turns: Array<{
    user: string;
    assistant: string;
  }>;
};

type SampleProjectSeed = {
  title: string;
  notes: string;
  nodes: SampleNodeSeed[];
};

const NODE_POSITIONS: Record<keyof typeof SAMPLE_NODE_IDS, NodePosition> = {
  root: { x: ROOT_POSITION.x, y: ROOT_POSITION.y },
  transformerVsRnn: {
    x: ROOT_POSITION.x + SAMPLE_BRANCH_GAP_X,
    y: ROOT_POSITION.y,
  },
  selfAttention: {
    x: ROOT_POSITION.x,
    y: ROOT_POSITION.y + SAMPLE_CONTINUE_GAP_Y,
  },
  sqrtDk: {
    x: ROOT_POSITION.x + SAMPLE_BRANCH_GAP_X,
    y: ROOT_POSITION.y + SAMPLE_CONTINUE_GAP_Y,
  },
  multiHead: {
    x: ROOT_POSITION.x,
    y: ROOT_POSITION.y + SAMPLE_CONTINUE_GAP_Y * 2,
  },
  kvCache: {
    x: ROOT_POSITION.x + SAMPLE_BRANCH_GAP_X,
    y: ROOT_POSITION.y + SAMPLE_CONTINUE_GAP_Y * 2,
  },
  positionalResidual: {
    x: ROOT_POSITION.x,
    y: ROOT_POSITION.y + SAMPLE_CONTINUE_GAP_Y * 3,
  },
};

const SAMPLE_PROJECT_SEEDS: Record<BranchMindLanguage, SampleProjectSeed> = {
  zh: {
    title: "深入理解 Transformer 与注意力机制",
    notes: `# Transformer 核心学习笔记

## 自注意力与缩放因子
> 来自节点: Transformer 全局架构：为什么它取代了 RNN → 自注意力机制：Q / K / V 的直觉与计算 → 为什么要除以 √d_k？梯度稳定性剖析

- 点积注意力通过 $QK^\\top$ 同时衡量任意两个词元的相关性，路径长度为 $O(1)$。
- 当 $q, k$ 各维独立且均值为 $0$、方差为 $1$ 时，点积 $q \\cdot k$ 的方差等于 $d_k$；除以 $\\sqrt{d_k}$ 将方差拉回 $1$，防止 Softmax 饱和导致梯度趋近于 $0$。

## 多头注意力与 KV Cache 权衡
> 来自节点: Transformer 全局架构：为什么它取代了 RNN → 自注意力机制：Q / K / V 的直觉与计算 → 多头注意力：并行捕捉多种语义关系 → 推理优化：大语言模型中的 KV Cache

- 多头注意力把高维表示拆分到多个子空间并行计算，分别捕捉句法、指代与语义关联。
- 自回归解码时缓存历史 token 的 $K$ 和 $V$，可将单步计算量从 $O(n^2)$ 降为 $O(n)$，但显存占用随层数、头数和上下文长度线性增长（GQA/MQA 用于压缩 KV 显存）。

## 架构稳定性要点
> 来自节点: Transformer 全局架构：为什么它取代了 RNN → 自注意力机制：Q / K / V 的直觉与计算 → 多头注意力：并行捕捉多种语义关系 → 位置编码、残差连接与 LayerNorm

- 自注意力本身对输入排列置换等变（permutation-equivariant），必须通过位置编码（正弦/RoPE）注入顺序信息。
- 现代大语言模型普遍采用 **Pre-LN** 结构：残差主干保持无阻尼恒等通路，大幅提升深层网络的训练稳定性。`,
    nodes: [
      {
        id: SAMPLE_NODE_IDS.root,
        parentId: null,
        branchType: "root",
        children: [SAMPLE_NODE_IDS.selfAttention, SAMPLE_NODE_IDS.transformerVsRnn],
        position: NODE_POSITIONS.root,
        title: "Transformer 全局架构：为什么它取代了 RNN",
        summary: "用全局并行自注意力替代逐步递推，同时解决长距离依赖和训练并行度瓶颈。",
        turns: [
          {
            user: "从整体视角看，Transformer 架构核心解决了什么问题，为什么它最终取代了 RNN？",
            assistant: `Transformer（*Attention Is All You Need*, 2017）做了一个激进的架构取舍：**完全移除循环（Recurrence）与卷积，只靠注意力机制和前馈网络建模序列**。

### 为什么 RNN 会遇到瓶颈？
1. **无法按时间步并行训练**：RNN 必须先算完 $h_{t-1}$ 才能算 $h_t$，GPU 的大规模矩阵并行能力被严重浪费。
2. **长距离信息衰减**：相距 $n$ 个词元的依赖必须经过 $n$ 次连乘，容易出现梯度消失或信息被覆盖。

### Transformer 的核心组成
每个标准解码器 / 编码器层都由两个子模块堆叠而成，并外包残差连接与归一化：
- **多头自注意力（Multi-Head Self-Attention）**：让序列中任意两个位置直接交换信息，交互路径长度恒为 $O(1)$。
- **逐位置前馈网络（FFN / MLP）**：对每个位置的表示独立做非线性变换与知识存储。

> 沿着下方主线可以逐步拆解 **自注意力 → 多头注意力 → 位置编码与残差结构**；也可以查看右侧分支对比 **Transformer 与 RNN / CNN**。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.selfAttention,
        parentId: SAMPLE_NODE_IDS.root,
        branchType: "continue",
        children: [SAMPLE_NODE_IDS.multiHead, SAMPLE_NODE_IDS.sqrtDk],
        position: NODE_POSITIONS.selfAttention,
        title: "自注意力机制：Q / K / V 的直觉与计算",
        summary: "通过 Query、Key、Value 的动态加权检索，为每个词元聚合全局上下文语义。",
        turns: [
          {
            user: "继续拆解：自注意力里的 Query、Key、Value 到底分别代表什么直觉？计算流程是怎样的？",
            assistant: `可以把自注意力理解成一次**可微分的软性字典查询**：序列中的每个 token 都会同时扮演“提问者”和“被检索条目”。

### Q / K / V 的直觉分工
输入矩阵 $X \\in \\mathbb{R}^{n \\times d}$ 分别乘以三个可学习权重矩阵 $W_Q, W_K, W_V$：
- **Query ($Q$)**：*“我现在需要找什么信息？”*（例如代词“它”正在寻找指代的名词）
- **Key ($K$)**：*“我身上有哪些可供匹配的标签？”*
- **Value ($V$)**：*“一旦被匹配上，我实际要贡献出的语义内容。”*

### 缩放点积注意力公式
$$\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right) V$$

计算分为三步：
1. **打分**：用 $QK^\\top$ 计算任意两两位置的相似度矩阵（大小 $n \\times n$）。
2. **缩放与归一化**：除以 $\\sqrt{d_k}$ 后做逐行 Softmax，得到总和为 $1$ 的注意力权重（解码器还会叠加因果掩码屏蔽未来词）。
3. **加权汇聚**：按权重对 $V$ 求加权平均，产出融合了上下文的新向量。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.multiHead,
        parentId: SAMPLE_NODE_IDS.selfAttention,
        branchType: "continue",
        children: [SAMPLE_NODE_IDS.positionalResidual, SAMPLE_NODE_IDS.kvCache],
        position: NODE_POSITIONS.multiHead,
        title: "多头注意力：并行捕捉多种语义关系",
        summary: "把特征维度切分为多个独立注意力头，在同一层内同时关注句法、指代与局部搭配。",
        turns: [
          {
            user: "单头自注意力已经能算所有词之间的关系了，为什么还要拆成 Multi-Head（多头）？",
            assistant: `单头注意力在每个位置只产出一组 Softmax 权重，如果一个词同时需要关注**语法主语**、**邻近修饰词**和**跨句指代对象**，单一权重分布会被“平均化”，难以兼顾多种关系。

### 多头注意力的做法
将总隐藏维度 $d_{\\text{model}}$ 均分为 $h$ 个头，每个头维度为 $d_k = d_{\\text{model}} / h$：
$$\\text{MultiHead}(Q, K, V) = \\text{Concat}(\\text{head}_1, \\dots, \\text{head}_h) W_O$$

### 两个关键优势
1. **不增加总参数与计算量**：$h$ 个低维头并行计算，总乘加次数与单个 $d_{\\text{model}}$ 维的注意力基本持平。
2. **子空间特化**：不同注意力头会自然分化——有的头负责追踪局部词序，有的头专门捕捉长距离指代或括号配对，最后通过 $W_O$ 线性融合回主通道。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.positionalResidual,
        parentId: SAMPLE_NODE_IDS.multiHead,
        branchType: "continue",
        children: [],
        position: NODE_POSITIONS.positionalResidual,
        title: "位置编码、残差连接与 LayerNorm",
        summary: "补齐自注意力缺失的序列顺序感，并依靠 Pre-LN 与残差通路支撑数十层深度训练。",
        turns: [
          {
            user: "除了注意力本身，位置编码、残差连接和 LayerNorm 在整个 Transformer 中各自扮演什么角色？",
            assistant: `如果只有纯自注意力，把一句话的词序彻底打乱后输出只会跟着置换——它本质上把输入看作**无序集合**。因此需要三大基础设施补齐“顺序”与“深度可训练性”：

### 1. 位置编码（Positional Encoding / RoPE）
- **绝对正弦位置编码**：在输入嵌入上叠加不同频率的 $\\sin / \\cos$ 波，使相对偏移能表示为线性旋转。
- **旋转位置编码（RoPE）**：现代 LLM（如 LLaMA、Qwen、DeepSeek）的主流选择，直接把位置信息以二维旋转作用在 $Q$ 和 $K$ 上，让点积天然只依赖相对距离 $m - n$。

### 2. 残差连接（Residual Connection）
每一层执行 $x \\leftarrow x + \\text{SubLayer}(x)$，为反向传播提供一条**梯度高速公路**，防止深层网络退化。

### 3. LayerNorm 与 Pre-LN 演进
- 原始论文采用 **Post-LN**（先加残差再归一化），深层训练非常依赖学习率 Warmup。
- 现代模型普遍改用 **Pre-LN / RMSNorm**（先归一化再进子层）：$x + \\text{SubLayer}(\\text{Norm}(x))$，梯度方差更稳定，扩展到上百层也不易发散。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.transformerVsRnn,
        parentId: SAMPLE_NODE_IDS.root,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.transformerVsRnn,
        title: "横向对比：Transformer vs RNN / CNN",
        summary: "从复杂度、并行度和长程依赖路径长度三个维度对比三大序列建模范式。",
        turns: [
          {
            user: "开个分支对比一下：Transformer、RNN 和 CNN 在序列建模上各自的优劣与适用边界是什么？",
            assistant: `三者的核心差异可以浓缩为**计算复杂度、顺序操作数、任意两点的最长交互路径**三个指标（设序列长度为 $n$，隐藏维度为 $d$，卷积核宽为 $k$）：

| 架构 | 每层复杂度 | 顺序步数（并行度） | 最长依赖路径 | 核心取舍 |
| --- | --- | --- | --- | --- |
| **Self-Attention** | $O(n^2 \\cdot d)$ | $O(1)$（完全并行） | $O(1)$ | 长文本显存/算力随 $n^2$ 增长 |
| **RNN / LSTM** | $O(n \\cdot d^2)$ | $O(n)$（串行） | $O(n)$ | 推理单步 $O(1)$，但难以并行训练 |
| **CNN（卷积）** | $O(k \\cdot n \\cdot d^2)$ | $O(1)$（完全并行） | $O(\\log_k n)$ | 局部归纳偏置强，跨长距离需堆叠多层 |

### 工程上的直观结论
- **当 $n < d$ 或中等上下文（数千到数万 token）**：Transformer 的 $O(1)$ 并行与全局交互优势具有压倒性。
- **超长上下文（百万级 token）**：纯二次复杂度成本变高，这也是近年 **FlashAttention、线性注意力、Mamba（状态空间模型）以及混合架构** 持续演进的原因。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.sqrtDk,
        parentId: SAMPLE_NODE_IDS.selfAttention,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.sqrtDk,
        title: "为什么要除以 √d_k？梯度稳定性剖析",
        summary: "从点积方差随维度线性增长推导出 √d_k 缩放，并进一步讨论它与 LayerNorm 的分工。",
        turns: [
          {
            user: "自注意力公式里为什么要特意除以 √d_k？不除会发生什么具体问题？",
            assistant: `不除 $\\sqrt{d_k}$ 时，当单头维度 $d_k$ 较大（例如 $64$ 或 $128$），点积 $q \\cdot k$ 的数值幅度会急剧放大，直接把 Softmax 推入**梯度饱和区**。

### 方差推导
假设 $q_i, k_i$ 相互独立，且满足均值为 $0$、方差为 $1$：
$$\\text{Var}(q \\cdot k) = \\text{Var}\\left(\\sum_{i=1}^{d_k} q_i k_i\\right) = \\sum_{i=1}^{d_k} \\text{Var}(q_i)\\text{Var}(k_i) = d_k$$

因此点积的标准差是 $\\sqrt{d_k}$。如果 $d_k = 64$，点积的典型波动会放大 $8$ 倍。

### Softmax 饱和的后果
- 输入值差异过大时，Softmax 输出会迅速塌缩成接近 One-Hot 的分布（某个位置接近 $1$，其余接近 $0$）。
- 在极端区域，Softmax 的雅可比矩阵元素 $p_i(\\delta_{ij} - p_j) \\approx 0$，**反向传播梯度几乎消失**，模型早期很难学会调整注意力分配。

除以 $\\sqrt{d_k}$ 后，点积方差重新回到 $1$，Softmax 保持在灵敏且平滑的梯度区间内。`,
          },
          {
            user: "追问一步：既然前面已经有 LayerNorm 把输入归一化了，为什么不能靠 LayerNorm 替代除以 √d_k？",
            assistant: `非常好的追问！LayerNorm 和 $\\frac{1}{\\sqrt{d_k}}$ 解决的是**不同环节的尺度问题**，二者不能互相替代：

1. **LayerNorm 只保证每个分量方差约为 $1$**：它让 $q$ 和 $k$ 的单个维度 $q_i, k_i$ 保持 $O(1)$ 尺度，但**点积是把 $d_k$ 个维度加在一起**——求和动作本身就会把方差乘上 $d_k$。
2. **缩放发生在点积之后、Softmax 之前**：LayerNorm 在线性投影之前（或之后）无法消除“维度累加导致的方差膨胀”。
3. **顺带解耦超参数**：显式除以 $\\sqrt{d_k}$ 后，改变单头维度（比如从 $d_k = 64$ 扩到 $128$）时，注意力 logits 的数值分布依然稳定，不需要重新大幅调整初始化或学习率。`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.kvCache,
        parentId: SAMPLE_NODE_IDS.multiHead,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.kvCache,
        title: "推理优化：大语言模型中的 KV Cache",
        summary: "拆解自回归生成时的重复计算，以及 KV Cache 带来的算力节省与显存带宽权衡。",
        turns: [
          {
            user: "把多头注意力落到实际 LLM 推理上：大家常说的 KV Cache 到底缓存了什么，它怎么在显存和速度之间权衡？",
            assistant: `在自回归解码阶段，模型每次只生成 **1 个新 token**。由于因果掩码限制，历史 token 的表示不会受未来词影响，因此它们在每一层算出的 $K$ 和 $V$ 向量**完全不变**。

### KV Cache 的核心机制
- **Prefill（预填充）阶段**：并行处理全部输入 prompt，把每层每个位置的 $(K, V)$ 写入显存缓存。
- **Decode（解码）阶段**：新 token 只需计算自己的 $(q_t, k_t, v_t)$，将 $(k_t, v_t)$ 追加到缓存末尾，再拿 $q_t$ 与整个历史 $K_{\\le t}, V_{\\le t}$ 做注意力。

### 速度与显存的权衡
- **计算收益**：生成第 $t$ 个 token 时，注意力投影与计算复杂度从 $O(t^2)$ 降到 $O(t)$，吞吐大幅提升。
- **显存代价**：单个序列的 KV Cache 占用约：
$$\\text{Memory} \\approx 2 \\times n_{\\text{layers}} \\times n_{\\text{kv\\_heads}} \\times d_{\\text{head}} \\times L \\times \\text{bytes}$$
长上下文和大 Batch 下，推理往往从**算力受限（Compute-bound）**转为**显存带宽受限（Memory-bandwidth-bound）**——这直接催生了 **GQA（分组查询注意力）**、**MLA（多头潜在注意力）** 和 **PagedAttention** 等现代优化技术。`,
          },
        ],
      },
    ],
  },
  en: {
    title: "Understanding Transformers & Attention",
    notes: `# Transformer Study Notes

## Self-Attention & Scaling Factor
> From node: Transformer Big Picture: Why It Replaced RNNs → Self-Attention Intuition: Q, K, and V → Why Divide by √d_k? Variance & Gradient Stability

- Dot-product attention measures pairwise relevance via $QK^\\top$ in a single step ($O(1)$ path length between any two tokens).
- For independent zero-mean, unit-variance entries in $q$ and $k$, $\\text{Var}(q \\cdot k) = d_k$; dividing by $\\sqrt{d_k}$ restores unit variance and keeps Softmax out of vanishing-gradient saturation.

## Multi-Head Attention & KV Cache Tradeoffs
> From node: Transformer Big Picture: Why It Replaced RNNs → Self-Attention Intuition: Q, K, and V → Multi-Head Attention: Parallel Representation Subspaces → Inference Optimization: KV Cache in LLMs

- Splitting $d_{\\text{model}}$ across parallel heads lets a single layer track syntax, coreference, and local phrasing simultaneously without raising total FLOPs.
- Caching historical $K$ and $V$ tensors turns per-token autoregressive decoding from $O(n^2)$ into $O(n)$, trading compute for GPU memory bandwidth (mitigated by GQA/MLA and PagedAttention).

## Training Stability Essentials
> From node: Transformer Big Picture: Why It Replaced RNNs → Self-Attention Intuition: Q, K, and V → Multi-Head Attention: Parallel Representation Subspaces → Positional Encoding, Residuals & LayerNorm

- Pure self-attention is permutation-equivariant, so positional encodings (Sinusoidal / RoPE) are required to represent token order.
- Modern LLMs use **Pre-LN** residual blocks so gradients flow through an unobstructed identity path across dozens of layers.`,
    nodes: [
      {
        id: SAMPLE_NODE_IDS.root,
        parentId: null,
        branchType: "root",
        children: [SAMPLE_NODE_IDS.selfAttention, SAMPLE_NODE_IDS.transformerVsRnn],
        position: NODE_POSITIONS.root,
        title: "Transformer Big Picture: Why It Replaced RNNs",
        summary: "Replaces sequential recurrence with global parallel attention to unlock GPU scaling and short dependency paths.",
        turns: [
          {
            user: "From a big-picture perspective, what core bottlenecks did the Transformer solve, and why did it replace RNNs?",
            assistant: `The Transformer (*Attention Is All You Need*, 2017) made a bold architectural bet: **drop recurrence and convolutions entirely, and model sequences with attention plus feed-forward layers alone**.

### Why RNNs Hit a Wall
1. **No parallel training across time steps**: computing hidden state $h_t$ strictly waits on $h_{t-1}$, leaving modern GPU matrix units under-utilized.
2. **Long-range signal decay**: information between tokens $n$ steps apart must survive $n$ sequential state updates, making gradients vanish or memories overwrite.

### Inside a Transformer Block
Each layer pairs two sub-layers wrapped in residual connections and normalization:
- **Multi-Head Self-Attention**: connects every pair of tokens directly with an $O(1)$ interaction path.
- **Position-wise Feed-Forward Network (FFN)**: applies a shared non-linear transformation independently to each token representation.

> Follow the main thread downward to unpack **Self-Attention → Multi-Head Attention → Positional Encoding & Residuals**, or inspect the side branch comparing **Transformers vs RNNs & CNNs**.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.selfAttention,
        parentId: SAMPLE_NODE_IDS.root,
        branchType: "continue",
        children: [SAMPLE_NODE_IDS.multiHead, SAMPLE_NODE_IDS.sqrtDk],
        position: NODE_POSITIONS.selfAttention,
        title: "Self-Attention Intuition: Q, K, and V",
        summary: "Soft differentiable lookup where every token queries the rest of the sequence to aggregate context.",
        turns: [
          {
            user: "Walk me through Self-Attention: what is the intuition behind Query, Key, and Value, and how are they computed?",
            assistant: `Think of self-attention as a **differentiable soft dictionary lookup** where every token in the sequence acts simultaneously as a searcher and a searchable record.

### Roles of Q, K, and V
Given token embeddings $X \\in \\mathbb{R}^{n \\times d}$, three learned projections create:
- **Query ($Q = XW_Q$)**: *"What context am I looking for right now?"* (e.g., a pronoun searching for its antecedent).
- **Key ($K = XW_K$)**: *"What labels describe what I contain?"*
- **Value ($V = XW_V$)**: *"What semantic payload do I pass along if matched?"*

### Scaled Dot-Product Attention
$$\\text{Attention}(Q, K, V) = \\text{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right) V$$

Three steps happen in parallel for all tokens:
1. **Score**: $QK^\\top$ produces an $n \\times n$ pairwise similarity matrix.
2. **Scale & Normalize**: divide by $\\sqrt{d_k}$ and apply row-wise Softmax (plus a causal mask in decoders so tokens cannot peek ahead).
3. **Aggregate**: blend the $V$ vectors according to the resulting attention weights.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.multiHead,
        parentId: SAMPLE_NODE_IDS.selfAttention,
        branchType: "continue",
        children: [SAMPLE_NODE_IDS.positionalResidual, SAMPLE_NODE_IDS.kvCache],
        position: NODE_POSITIONS.multiHead,
        title: "Multi-Head Attention: Parallel Representation Subspaces",
        summary: "Splits hidden dimensions into multiple attention heads so one layer captures syntax, coreference, and phrasing in parallel.",
        turns: [
          {
            user: "If a single self-attention head already connects all tokens, why split it into multiple heads?",
            assistant: `A single attention head produces only **one** Softmax weight distribution per token. When a word simultaneously needs to attend to its grammatical subject, an adjacent modifier, and a distant entity, averaging everything into one distribution blurs those distinct signals.

### How Multi-Head Attention Works
Instead of one $d_{\\text{model}}$-dimensional head, project into $h$ smaller subspaces of width $d_k = d_{\\text{model}} / h$:
$$\\text{MultiHead}(Q, K, V) = \\text{Concat}(\\text{head}_1, \\dots, \\text{head}_h) W_O$$

### Why It Pays Off
1. **Roughly the same FLOPs**: because each head shrinks by $1/h$, running $h$ heads in parallel costs about the same compute as one full-width head.
2. **Specialized attention patterns**: heads naturally specialize—some track local adjacency, others resolve pronouns or matching brackets—before $W_O$ mixes their outputs back into the residual stream.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.positionalResidual,
        parentId: SAMPLE_NODE_IDS.multiHead,
        branchType: "continue",
        children: [],
        position: NODE_POSITIONS.positionalResidual,
        title: "Positional Encoding, Residuals & LayerNorm",
        summary: "Injects sequence order into permutation-equivariant attention and stabilizes gradient flow across deep stacks.",
        turns: [
          {
            user: "Beyond attention itself, why are positional encoding, residual connections, and LayerNorm essential to making Transformers train?",
            assistant: `Without order cues, pure self-attention treats a sentence as a **bag of tokens**: shuffling the inputs simply shuffles the outputs. Three structural pieces complete the architecture:

### 1. Positional Encoding (Sinusoidal & RoPE)
- **Sinusoidal embeddings** add multi-frequency $\\sin / \\cos$ waves so relative offsets correspond to linear rotations.
- **Rotary Position Embeddings (RoPE)**—used in modern LLMs like LLaMA, Qwen, and DeepSeek—rotate $Q$ and $K$ directly in 2D subspaces so their dot product naturally depends on relative distance $m - n$.

### 2. Residual Connections
Updating $x \\leftarrow x + \\text{SubLayer}(x)$ creates an **identity highway** for gradients, allowing deep stacks to refine representations incrementally instead of overwriting them.

### 3. LayerNorm & the Pre-LN Shift
- The original 2017 paper used **Post-LN** (normalize after adding the residual), which is brittle at depth without careful learning-rate warmup.
- Modern Transformers adopt **Pre-LN / RMSNorm**—$x + \\text{SubLayer}(\\text{Norm}(x))$—keeping gradient norms well-behaved across 50–100+ layers.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.transformerVsRnn,
        parentId: SAMPLE_NODE_IDS.root,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.transformerVsRnn,
        title: "Comparison: Transformer vs RNN & CNN",
        summary: "Compares per-layer complexity, sequential steps, and maximum dependency path across sequence architectures.",
        turns: [
          {
            user: "Let's branch off and compare Transformers against RNNs and CNNs: where does each architecture win or struggle?",
            assistant: `The classic comparison rests on three metrics for sequence length $n$, model width $d$, and kernel size $k$:

| Architecture | Complexity / Layer | Sequential Ops | Max Path Length | Primary Tradeoff |
| --- | --- | --- | --- | --- |
| **Self-Attention** | $O(n^2 \\cdot d)$ | $O(1)$ (parallel) | $O(1)$ | Quadratic memory/compute in $n$ |
| **RNN / LSTM** | $O(n \\cdot d^2)$ | $O(n)$ (serial) | $O(n)$ | $O(1)$ decoding state, poor training parallelism |
| **CNN** | $O(k \\cdot n \\cdot d^2)$ | $O(1)$ (parallel) | $O(\\log_k n)$ | Strong local bias, needs depth for global context |

### Practical Takeaway
- **Short-to-medium contexts (up to tens of thousands of tokens)**: $O(1)$ parallelism plus direct global lookup makes Transformers dominant.
- **Ultra-long sequences (100k–1M+ tokens)**: quadratic attention pressure drives optimizations like **FlashAttention**, sliding-window attention, and hybrid **state-space models (Mamba)**.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.sqrtDk,
        parentId: SAMPLE_NODE_IDS.selfAttention,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.sqrtDk,
        title: "Why Divide by √d_k? Variance & Gradient Stability",
        summary: "Derives why unscaled dot products grow in variance with d_k and clarifies why LayerNorm alone doesn't replace scaling.",
        turns: [
          {
            user: "Why does Scaled Dot-Product Attention divide by √d_k? What actually breaks if you omit it?",
            assistant: `Without dividing by $\\sqrt{d_k}$, large head dimensions ($d_k = 64$ or $128$) push dot products to large magnitudes and drive Softmax into **flat, vanishing-gradient regions**.

### Variance Derivation
Suppose entries $q_i, k_i$ are independent with mean $0$ and variance $1$:
$$\\text{Var}(q \\cdot k) = \\text{Var}\\left(\\sum_{i=1}^{d_k} q_i k_i\\right) = \\sum_{i=1}^{d_k} \\text{Var}(q_i)\\text{Var}(k_i) = d_k$$

So the standard deviation grows as $\\sqrt{d_k}$—an $8\\times$ spread at $d_k = 64$.

### What Happens in Softmax
- Extreme logits make Softmax output collapse toward a one-hot spike (one weight $\\approx 1$, all others $\\approx 0$).
- In those saturated tails, Softmax derivatives $p_i(\\delta_{ij} - p_j)$ shrink toward $0$, starving early training of useful gradients.

Dividing by $\\sqrt{d_k}$ normalizes the dot-product variance back to $1$, keeping Softmax responsive.`,
          },
          {
            user: "Follow-up: since LayerNorm already normalizes activations entering the layer, why can't LayerNorm alone replace dividing by √d_k?",
            assistant: `Great follow-up—LayerNorm and $\\frac{1}{\\sqrt{d_k}}$ operate at **different stages** and solve distinct effects:

1. **LayerNorm normalizes per-feature variance to $1$**: each component $q_i, k_i$ stays $O(1)$, yet **summing $d_k$ products together** still produces a dot product whose variance scales linearly with $d_k$.
2. **Scaling acts right between dot product and Softmax**: normalization upstream cannot undo variance growth created by the inner-product sum itself.
3. **Hyperparameter invariance**: keeping $\\frac{1}{\\sqrt{d_k}}$ explicit lets you widen head dimensions (e.g., $64 \\to 128$) without retuning initialization scales or learning rates.`,
          },
        ],
      },
      {
        id: SAMPLE_NODE_IDS.kvCache,
        parentId: SAMPLE_NODE_IDS.multiHead,
        branchType: "branch",
        children: [],
        position: NODE_POSITIONS.kvCache,
        title: "Inference Optimization: KV Cache in LLMs",
        summary: "Explains what KV Cache stores during autoregressive decoding and how it trades compute for GPU memory bandwidth.",
        turns: [
          {
            user: "Connecting Multi-Head Attention to real LLM inference: what does KV Cache store, and what is the speed vs. memory tradeoff?",
            assistant: `During autoregressive generation, an LLM emits **one new token per step**. Because causal masking prevents earlier tokens from attending to future ones, every past token's projected $K$ and $V$ vectors **never change** once computed.

### How KV Cache Works
- **Prefill phase**: process the entire prompt in parallel and cache every layer's $(K, V)$ tensors in GPU memory.
- **Decode phase**: compute only $(q_t, k_t, v_t)$ for the newest token, append $(k_t, v_t)$ to the cache, and attend $q_t$ over all cached $K_{\\le t}, V_{\\le t}$.

### Speed vs. Memory Tradeoff
- **Compute saved**: cuts per-step attention work from $O(t^2)$ to $O(t)$, dramatically reducing time-per-output-token.
- **Memory cost**: per sequence, cache size grows linearly with context length $L$:
$$\\text{Memory} \\approx 2 \\times n_{\\text{layers}} \\times n_{\\text{kv\\_heads}} \\times d_{\\text{head}} \\times L \\times \\text{bytes}$$
At long contexts or large batch sizes, decoding shifts from **compute-bound** to **memory-bandwidth-bound**—motivating **GQA (Grouped-Query Attention)**, **MLA (Multi-head Latent Attention)**, and **PagedAttention**.`,
          },
        ],
      },
    ],
  },
};

function buildNodeMessages(nodeId: string, turns: SampleNodeSeed["turns"]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  let offsetSeconds = 0;

  turns.forEach((turn, turnIndex) => {
    const userTime = new Date(
      Date.parse(SAMPLE_CREATED_AT) + offsetSeconds * 1000,
    ).toISOString();
    offsetSeconds += 15;
    const assistantTime = new Date(
      Date.parse(SAMPLE_CREATED_AT) + offsetSeconds * 1000,
    ).toISOString();
    offsetSeconds += 30;

    messages.push(
      {
        id: `${nodeId}-msg-u-${turnIndex + 1}`,
        role: "user",
        content: turn.user,
        attachments: [],
        createdAt: userTime,
      },
      {
        id: `${nodeId}-msg-a-${turnIndex + 1}`,
        role: "assistant",
        content: turn.assistant,
        attachments: [],
        createdAt: assistantTime,
      },
    );
  });

  return messages;
}

export function createSampleProject(language: BranchMindLanguage): Project {
  const seed = SAMPLE_PROJECT_SEEDS[language];
  const nodes: Record<string, MindNode> = {};

  for (const nodeSeed of seed.nodes) {
    nodes[nodeSeed.id] = {
      id: nodeSeed.id,
      projectId: SAMPLE_PROJECT_ID,
      parentId: nodeSeed.parentId,
      title: nodeSeed.title,
      titleManuallyEdited: false,
      summary: nodeSeed.summary,
      messages: buildNodeMessages(nodeSeed.id, nodeSeed.turns),
      children: [...nodeSeed.children],
      position: { x: nodeSeed.position.x, y: nodeSeed.position.y },
      branchType: nodeSeed.branchType,
      collapsed: false,
      createdAt: SAMPLE_CREATED_AT,
      updatedAt: SAMPLE_CREATED_AT,
    };
  }

  return {
    id: SAMPLE_PROJECT_ID,
    title: seed.title,
    notes: seed.notes,
    rootNodeId: SAMPLE_NODE_IDS.root,
    nodes,
    createdAt: SAMPLE_CREATED_AT,
    updatedAt: SAMPLE_CREATED_AT,
  };
}
