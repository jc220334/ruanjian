import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { MyTripsSection } from "@/components/my-trips-section";
import {
  IconArrowRight,
  IconGitBranch,
  IconLayers,
  IconMapPin,
  IconShield,
  IconUsers,
} from "@/components/ui-icons";

export const dynamic = "force-dynamic";

export default function Home() {
  const databaseMode = process.env.TRIP_DATA_MODE === "db";
  return (
    <main className="landing-root">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <Link href="/" className="brand">
            <BrandMark />
            <span>
              周末共创<small>多人周末旅行协作工作台</small>
            </span>
          </Link>
          <div className="landing-nav-actions">
            <span className="header-mode-pill">
              <span className="status-dot" aria-hidden="true" />
              {databaseMode ? "成员协作空间" : "五人演示空间"}
            </span>
            <Link className="button primary" href="/trips/new">
              + 新建旅行
            </Link>
          </div>
        </div>
      </header>

      <section className="landing-bento-wrap">
        <div className="landing-hero-col">
          <span className="landing-eyebrow">
            <IconUsers size={14} />
            周末多人协作 · 共识与分轨行程
          </span>
          <h1>
            各有期待，
            <br />
            <span className="headline-accent">一起出发。</span>
          </h1>
          <p className="landing-lead">
            把群聊里的想法，变成每个人都能参与的周末。
            <br />
            共同计划、个人分支，以及变化时的下一步。
          </p>
          <div className="actions">
            <Link className="button hero-cta" href="/trips/new">
              开始计划周末
              <IconArrowRight size={16} />
            </Link>
            {!databaseMode && (
              <Link className="button" href="/trips/demo-five-person/collaborate">
                体验五人演示
              </Link>
            )}
          </div>
          <p className="landing-footnote">
            {databaseMode
              ? "成员协作空间 · 邀请加入并保存进度 · 不产生真实预订"
              : "比赛演示空间 · 模拟价格与交通数据 · 不产生真实预订"}
          </p>

          <div className="landing-fact-strip">
            <div className="landing-fact-card">
              <span className="fact-icon-box mint" aria-hidden="true">
                <IconGitBranch size={17} />
              </span>
              <strong>共识板 + 个人分轨</strong>
              <span>保留每条想法出处，早晚班返程各自独立成轨</span>
            </div>
            <div className="landing-fact-card">
              <span className="fact-icon-box coral" aria-hidden="true">
                <IconShield size={17} />
              </span>
              <strong>透明分摊 · 零自动扣款</strong>
              <span>共同、分支与个人费用清楚归属，全部需显式确认</span>
            </div>
          </div>
        </div>

        <div className="landing-stage-col" aria-label="周末协作界面概览">
          <article className="bento-photo-card">
            <div className="bento-photo-top">
              <span className="bento-pill-light">
                <IconMapPin size={14} />
                北京出发 · 周末海滨路线
              </span>
              <span className="bento-pill-light">12 月 5—6 日</span>
            </div>
            <div className="bento-photo-bottom">
              <div>
                <h2>同一段旅程，保留各自的节奏。</h2>
                <p>从需求共识到方案对比、共享时间轴与突发变更</p>
              </div>
              <div className="landing-avatar-stack" aria-label="五位同行成员">
                <span className="av-1">张</span>
                <span className="av-2">王</span>
                <span className="av-3">李</span>
                <span className="av-4">陈</span>
                <span className="av-5">周</span>
              </div>
            </div>
          </article>

          <article className="bento-mini-card">
            <div className="bento-mini-head">
              <span>分轨返程示意</span>
              <IconGitBranch size={16} />
            </div>
            <div className="rail-preview-list">
              <div className="rail-preview-row">
                <span>
                  <i className="dot-teal" aria-hidden="true" />
                  周六 14:00 共同出发
                </span>
                <span className="row-meta">5 人</span>
              </div>
              <div className="rail-preview-row branch">
                <span>
                  <i className="dot-coral" aria-hidden="true" />
                  周日 17:30 早班分支
                </span>
                <span className="row-meta">小王</span>
              </div>
              <div className="rail-preview-row branch">
                <span>
                  <i className="dot-coral" aria-hidden="true" />
                  周日 21:10 晚班分支
                </span>
                <span className="row-meta">小李</span>
              </div>
            </div>
          </article>

          <article className="bento-mini-card">
            <div className="bento-mini-head">
              <span>三套方案对比</span>
              <IconLayers size={16} />
            </div>
            <div className="scheme-bars">
              <div className="scheme-bar-item">
                <div className="scheme-bar-label">
                  <span>体验优先 · 高自由度</span>
                  <span className="bar-price coral">自由升级</span>
                </div>
                <div className="scheme-track">
                  <div className="scheme-fill-exp" />
                </div>
              </div>
              <div className="scheme-bar-item">
                <div className="scheme-bar-label">
                  <strong>稳妥平衡 · 推荐共识</strong>
                  <span className="bar-price teal">推荐共识</span>
                </div>
                <div className="scheme-track">
                  <div className="scheme-fill-safe" />
                </div>
              </div>
              <div className="scheme-bar-item">
                <div className="scheme-bar-label">
                  <span>高性价比 · 严控预算</span>
                  <span className="bar-price mint">严控预算</span>
                </div>
                <div className="scheme-track">
                  <div className="scheme-fill-budget" />
                </div>
              </div>
            </div>
          </article>
        </div>
      </section>

      {databaseMode && <MyTripsSection />}

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <span>周末共创 · Coastal Daylight</span>
          <span>从一句群聊想法，到一次透明安心的出发</span>
        </div>
      </footer>
    </main>
  );
}
