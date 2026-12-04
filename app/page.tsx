import Link from "next/link";
export const dynamic = "force-dynamic";
export default function Home() {
  const databaseMode = process.env.TRIP_DATA_MODE === "db";
  return (
    <main className="home">
      <p className="eyebrow">WEEKEND, TOGETHER</p>
      <h1>
        各有期待，
        <br />
        一起出发。
      </h1>
      <p>
        把群聊里的想法，变成每个人都能参与的周末。
        <br />
        共同计划、个人分支，以及变化时的下一步。
      </p>
      <div className="actions">
        <Link className="button primary" href="/trips/new">
          开始计划周末
        </Link>
        {!databaseMode && (
          <Link className="button" href="/trips/demo-five-person/collaborate">
            体验五人演示
          </Link>
        )}
      </div>
      <p className="hint">
        {databaseMode
          ? "成员协作空间 · 邀请加入并保存进度 · 不产生真实预订"
          : "比赛演示空间 · 模拟价格与交通数据 · 不产生真实预订"}
      </p>
      <div className="home-preview">
        <span>北京出发 · 五人同行</span>
        <h2>同一段旅程，保留各自的节奏。</h2>
        <p>共识与冲突 · 三种方案 · 个人费用 · 行程分支</p>
      </div>
    </main>
  );
}
