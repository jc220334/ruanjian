const milestones = [
  {
    index: "01",
    title: "理解需求",
    description: "把群聊、截图与表单整理成成员共同的旅行约束。",
  },
  {
    index: "02",
    title: "形成方案",
    description: "比较目的地、交通、住宿和完整费用，而不只是生成攻略。",
  },
  {
    index: "03",
    title: "持续执行",
    description: "用共享主干和个人分支应对预算差异与现场变化。",
  },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-6 py-8 sm:px-10 lg:py-12">
      <header className="flex items-center justify-between border-b border-emerald-950/10 pb-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.24em] text-emerald-800 uppercase">
            Weekend Trip Assistant
          </p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
            周末共创
          </h1>
        </div>
        <span className="rounded-full border border-emerald-800/20 bg-white/70 px-3 py-1.5 text-xs font-medium text-emerald-900">
          基础雏形 · v0.1
        </span>
      </header>

      <section className="grid flex-1 items-center gap-12 py-16 lg:grid-cols-[1.2fr_0.8fr] lg:py-24">
        <div>
          <p className="mb-5 inline-flex rounded-full border border-amber-700/20 bg-amber-50 px-3 py-1 text-sm text-amber-900">
            会理解 · 能协调 · 可应变
          </p>
          <h2 className="max-w-3xl text-4xl leading-[1.15] font-semibold tracking-[-0.04em] sm:text-5xl lg:text-6xl">
            从一句想法，
            <br />
            到一次安心出发。
          </h2>
          <p className="mt-7 max-w-2xl text-base leading-8 text-emerald-950/70 sm:text-lg">
            这不是另一个攻略生成器。它帮助一群人理解彼此的时间、预算与偏好，
            把分歧转化为可比较的方案和可执行的共享行程。
          </p>

          <div className="mt-9 flex flex-wrap gap-3">
            <span className="rounded-xl bg-emerald-950 px-5 py-3 text-sm font-medium text-white">
              工程骨架已就绪
            </span>
            <a
              className="rounded-xl border border-emerald-950/20 bg-white/65 px-5 py-3 text-sm font-medium transition hover:bg-white"
              href="/api/health"
            >
              查看系统状态
            </a>
          </div>
        </div>

        <div className="relative">
          <div className="absolute -inset-5 rotate-2 rounded-[2rem] bg-emerald-900/8" />
          <div className="relative rounded-[1.75rem] border border-emerald-950/10 bg-white/80 p-5 shadow-[0_24px_80px_rgba(24,56,40,0.12)] backdrop-blur">
            <div className="flex items-center justify-between border-b border-emerald-950/10 pb-4">
              <div>
                <p className="text-xs font-medium text-emerald-800">
                  演示旅行
                </p>
                <p className="mt-1 font-semibold">北京 → 青岛</p>
              </div>
              <span className="rounded-lg bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
                2 项待确认
              </span>
            </div>

            <div className="mt-5 space-y-3">
              {milestones.map((item) => (
                <article
                  className="grid grid-cols-[2.2rem_1fr] gap-3 rounded-2xl border border-emerald-950/8 bg-[#fbfaf6] p-4"
                  key={item.index}
                >
                  <span className="text-sm font-semibold text-emerald-700">
                    {item.index}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold">{item.title}</h3>
                    <p className="mt-1 text-xs leading-5 text-emerald-950/60">
                      {item.description}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-emerald-950/10 pt-6 text-xs text-emerald-950/55">
        <p>第一阶段：可运行工程骨架与健康检查</p>
        <p>Next.js · TypeScript · Prisma · Vitest</p>
      </footer>
    </main>
  );
}
