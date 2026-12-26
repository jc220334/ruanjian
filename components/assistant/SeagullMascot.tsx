"use client";

import { useId } from "react";
import type { PetMood } from "@/lib/assistant/types";
import s from "./assistant.module.css";

type SeagullMascotProps = {
  mood: PetMood;
  dragging?: boolean;
  poked?: boolean;
  size?: number;
  facing?: "left" | "right";
  className?: string;
};

/**
 * 原创矢量吉祥物「漫游小海鸥（小鸥）」
 * 特征：暖沙帆布探险渔夫帽（主题色帽带 + 金色指南针徽章）+ 珊瑚旅行领巾 + 复古斜挎小相机
 */
export function SeagullMascot({
  mood,
  dragging = false,
  poked = false,
  size = 84,
  facing = "left",
  className,
}: SeagullMascotProps) {
  const uid = useId().replace(/:/g, "");
  const bodyGrad = `${uid}-body`;
  const bellyShadow = `${uid}-belly`;
  const wingGrad = `${uid}-wing`;
  const tailGrad = `${uid}-tail`;
  const hatGrad = `${uid}-hat`;
  const hatBrimGrad = `${uid}-hat-brim`;
  const beakGrad = `${uid}-beak`;
  const footGrad = `${uid}-foot`;
  const cheekGrad = `${uid}-cheek`;
  const lensGrad = `${uid}-lens`;
  const camBodyGrad = `${uid}-cam`;
  const compassGrad = `${uid}-compass`;
  const haloGrad = `${uid}-halo`;

  const stateClass = dragging
    ? s.mascotDragging
    : poked
      ? s.mascotPoked
      : mood === "celebrate"
        ? s.mascotCelebrate
        : mood === "todo"
          ? s.mascotTodo
          : mood === "sleep"
            ? s.mascotSleep
            : s.mascotIdle;

  const isHappy = poked || mood === "celebrate";
  const isSleeping = !dragging && !poked && mood === "sleep";
  const isSurprised = dragging;
  const showFlash = poked || mood === "celebrate";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${s.mascotSvg} ${stateClass} ${className ?? ""}`}
      aria-hidden="true"
    >
      <defs>
        {/* 柔和背光圆晕，确保亮暗主题都清晰立体 */}
        <radialGradient id={haloGrad} cx="50%" cy="46%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
          <stop offset="68%" stopColor="#E4F3F7" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#E4F3F7" stopOpacity="0" />
        </radialGradient>

        {/* 奶白羽身暖阳渐变 */}
        <radialGradient id={bodyGrad} cx="42%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="58%" stopColor="#FBF9F4" />
          <stop offset="100%" stopColor="#E5EFF4" />
        </radialGradient>

        {/* 腹部淡海雾投影 */}
        <linearGradient id={bellyShadow} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#C9DFE8" stopOpacity="0" />
          <stop offset="100%" stopColor="#9EC0CF" stopOpacity="0.52" />
        </linearGradient>

        {/* 海鸥蓝灰翼羽 */}
        <linearGradient id={wingGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#6E99AE" />
          <stop offset="65%" stopColor="#4A748A" />
          <stop offset="100%" stopColor="#325568" />
        </linearGradient>

        <linearGradient id={tailGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#89B0C2" />
          <stop offset="100%" stopColor="#446B80" />
        </linearGradient>

        {/* 暖沙帆布渔夫帽 */}
        <linearGradient id={hatGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FCE9C5" />
          <stop offset="55%" stopColor="#F0CF95" />
          <stop offset="100%" stopColor="#D9AD6A" />
        </linearGradient>
        <linearGradient id={hatBrimGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F4DAAC" />
          <stop offset="100%" stopColor="#CE9F5B" />
        </linearGradient>

        {/* 珊瑚橘鸟喙与蹼足 */}
        <linearGradient id={beakGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFB85C" />
          <stop offset="58%" stopColor="#F28A38" />
          <stop offset="100%" stopColor="#D9672B" />
        </linearGradient>
        <linearGradient id={footGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFA24C" />
          <stop offset="100%" stopColor="#DD6A2C" />
        </linearGradient>

        {/* 柔粉腮红 */}
        <radialGradient id={cheekGrad} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FF9685" stopOpacity="0.88" />
          <stop offset="100%" stopColor="#FF9685" stopOpacity="0" />
        </radialGradient>

        {/* 复古小相机机身与蓝宝石镜头 */}
        <linearGradient id={camBodyGrad} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#FFFDF9" />
          <stop offset="55%" stopColor="#EDE8DF" />
          <stop offset="100%" stopColor="#CBC4B8" />
        </linearGradient>
        <radialGradient id={lensGrad} cx="35%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#92E6F2" />
          <stop offset="45%" stopColor="#2687A3" />
          <stop offset="100%" stopColor="#123A4A" />
        </radialGradient>

        {/* 金色指南针徽章 */}
        <linearGradient id={compassGrad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFE89E" />
          <stop offset="55%" stopColor="#F2B84B" />
          <stop offset="100%" stopColor="#C4821E" />
        </linearGradient>
      </defs>

      {/* 极轻背光，提升视觉聚焦感 */}
      <circle cx="60" cy="62" r="52" fill={`url(#${haloGrad})`} />

      {/* 地面柔影 */}
      <ellipse
        className={s.mascotShadow}
        cx="60"
        cy="108"
        rx="28"
        ry="5.5"
        fill="#173844"
        opacity="0.18"
      />

      {/* 整体水平翻转：贴在左侧时面向右，贴在右侧时面向左 */}
      <g transform={facing === "right" ? "translate(120 0) scale(-1 1)" : undefined}>
        {/* 主体呼吸与弹跳层 */}
        <g className={s.mascotBodyGroup}>
          {/* 小巧蓝灰尾羽 */}
          <g className={s.mascotTail}>
            <path
              d="M84 79 C95 76 105 71 107 76 C108 80 100 86 89 88 Z"
              fill={`url(#${tailGrad})`}
              stroke="#23414D"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <path
              d="M90 83 C98 83 104 82 103 86 C101 90 92 91 84 89 Z"
              fill="#537D91"
              stroke="#23414D"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
          </g>

          {/* 橘色小蹼足 */}
          <g className={s.mascotFootBack}>
            <path
              d="M68 97 L69 103 C67 104 64 106 66 107.5 C70 108 75 107.5 79 106 C80.5 105.2 79 103.2 76 102.5 L74 96.5"
              fill={`url(#${footGrad})`}
              stroke="#23414D"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
          <g className={s.mascotFootFront}>
            <path
              d="M47 98 L46 104.5 C43.5 105 40 106.5 41.5 108 C46 109.5 52 109 57 107 C58.5 106.2 57 104 53.5 103.5 L53.5 97.5"
              fill={`url(#${footGrad})`}
              stroke="#23414D"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>

          {/* 后侧左翼（略偏左前方外展，庆祝/拖拽时双翅扇动） */}
          <g className={s.mascotWingBack}>
            <path
              d="M35 66 C23 64 16 70 15 79 C15 84 21 86 27 83 C32 80 35 76 37 73"
              fill={`url(#${wingGrad})`}
              stroke="#23414D"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M19 79 C21 82 25 81 28 78"
              stroke="#A9CBDA"
              strokeWidth="1.6"
              strokeLinecap="round"
              opacity="0.7"
            />
          </g>

          {/* 圆润饱满的海鸥奶白身体与头部（一体式 Q 版轮廓） */}
          <path
            d="M32 54 C31 31 45 21 62 21 C79 21 91 32 90 52 C90 59 95 66 95 76 C95 93 80 102 60 102 C39 102 27 92 27 76 C27 67 32 61 32 54 Z"
            fill={`url(#${bodyGrad})`}
            stroke="#23414D"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />

          {/* 腹部柔和海雾阴影 + 高光绒毛 */}
          <path
            d="M31 80 C34 94 46 100 60 100 C74 100 86 94 91 81 C83 90 73 94 60 94 C48 94 38 90 31 80 Z"
            fill={`url(#${bellyShadow})`}
          />
          <ellipse
            cx="48"
            cy="35"
            rx="11"
            ry="5"
            transform="rotate(-18 48 35)"
            fill="#FFFFFF"
            opacity="0.75"
          />

          {/* 俏皮小呆毛 */}
          <path
            d="M72 22 C75 16 81 14 83 18 C80 19 77 20 76 23"
            fill="#FBF9F4"
            stroke="#23414D"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {/* 斜挎小相机肩带（从右肩斜穿至左腰） */}
          <path
            d="M84 61 C71 70 53 77 35 81"
            stroke="#9C6038"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M84 61 C71 70 53 77 35 81"
            stroke="#E5B487"
            strokeWidth="1"
            strokeLinecap="round"
            strokeDasharray="2.5 2.5"
            opacity="0.85"
          />

          {/* 珊瑚色旅行领巾（跟随风格强调色里的暖珊瑚） */}
          <g className={s.mascotScarf}>
            {/* 飘动的双领巾尾带 */}
            <path
              d="M79 65 C87 69 96 67 101 72 C98 76 92 77 85 74 Z"
              fill="var(--branch-accent, #d65f46)"
              stroke="#23414D"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            <path
              d="M76 67 C82 74 88 78 90 83 C85 83 78 78 73 72 Z"
              fill="#EA785E"
              stroke="#23414D"
              strokeWidth="2.1"
              strokeLinejoin="round"
            />
            {/* 环颈主体 */}
            <path
              d="M32 61 C44 68 72 68 86 60 C88 62 88 66 85 68 C70 76 43 76 30 68 C28 66 29 62 32 61 Z"
              fill="var(--branch-accent, #d65f46)"
              stroke="#23414D"
              strokeWidth="2.3"
              strokeLinejoin="round"
            />
            {/* 领巾白色细条纹点缀 */}
            <path
              d="M36 67 C49 72 69 72 82 65"
              stroke="#FFF3EE"
              strokeWidth="1.7"
              strokeLinecap="round"
              opacity="0.85"
            />
            {/* 领巾结 */}
            <ellipse
              cx="74"
              cy="67"
              rx="4.8"
              ry="4"
              fill="#F08065"
              stroke="#23414D"
              strokeWidth="2"
            />
          </g>

          {/* 复古迷你斜挎旅行相机 */}
          <g className={s.mascotCamera} transform="translate(33 74) rotate(-8)">
            {/* 相机顶部小取景器与快门 */}
            <rect
              x="6"
              y="-3"
              width="7"
              height="4"
              rx="1.2"
              fill="#D4CEC3"
              stroke="#23414D"
              strokeWidth="1.7"
            />
            <rect
              x="16.5"
              y="-2.4"
              width="4.2"
              height="2.8"
              rx="1"
              fill="#E55C48"
              stroke="#23414D"
              strokeWidth="1.4"
            />
            {/* 机身 */}
            <rect
              x="0"
              y="0"
              width="24"
              height="16.5"
              rx="4.2"
              fill={`url(#${camBodyGrad})`}
              stroke="#23414D"
              strokeWidth="2"
            />
            {/* 皮革中带 */}
            <rect x="1" y="6" width="22" height="5.5" fill="#7D5239" opacity="0.28" />
            {/* 闪光灯小窗 */}
            <rect
              x="3.5"
              y="2.7"
              width="4.5"
              height="2.8"
              rx="0.9"
              fill="#FFF2B8"
              stroke="#23414D"
              strokeWidth="1.1"
            />
            {/* 蓝宝石玻璃镜头 */}
            <circle
              cx="13.5"
              cy="8.6"
              r="5.6"
              fill="#DCE4E8"
              stroke="#23414D"
              strokeWidth="1.7"
            />
            <circle cx="13.5" cy="8.6" r="3.9" fill={`url(#${lensGrad})`} />
            <circle cx="12.1" cy="7.2" r="1.4" fill="#FFFFFF" opacity="0.95" />
            <circle cx="15.1" cy="9.9" r="0.7" fill="#A9F3FF" opacity="0.85" />
            {/* 开心或被戳时的相机闪光星芒 */}
            {showFlash && (
              <g className={s.mascotFlash} transform="translate(5.6 4)">
                <path
                  d="M0 -8 L1.8 -1.8 L8 0 L1.8 1.8 L0 8 L-1.8 1.8 L-8 0 L-1.8 -1.8 Z"
                  fill="#FFF7C2"
                  stroke="#F4B43A"
                  strokeWidth="0.9"
                />
              </g>
            )}
          </g>

          {/* 腮红 */}
          <ellipse
            cx="40"
            cy="56"
            rx="6.5"
            ry="3.8"
            fill={`url(#${cheekGrad})`}
            opacity={isHappy ? 1 : 0.72}
          />
          <ellipse
            cx="71"
            cy="56"
            rx="6"
            ry="3.6"
            fill={`url(#${cheekGrad})`}
            opacity={isHappy ? 1 : 0.65}
          />

          {/* 表情眼睛 */}
          {isSleeping ? (
            <g stroke="#23414D" strokeWidth="2.8" strokeLinecap="round" fill="none">
              <path d="M40 48 C43 52 48 52 51 48" />
              <path d="M62 48 C65 52 70 52 73 48" />
            </g>
          ) : isHappy ? (
            <g stroke="#23414D" strokeWidth="2.9" strokeLinecap="round" fill="none">
              <path d="M39.5 49.5 C42.5 43.5 48.5 43.5 51.5 49.5" />
              <path d="M61.5 49.5 C64.5 43.5 70.5 43.5 73.5 49.5" />
            </g>
          ) : isSurprised ? (
            <g>
              <circle cx="45.5" cy="47.5" r="5.3" fill="#17303A" />
              <circle cx="43.8" cy="45.5" r="2.1" fill="#FFFFFF" />
              <circle cx="47.4" cy="49.5" r="0.9" fill="#9DE3EE" />

              <circle cx="66.5" cy="47.5" r="5.3" fill="#17303A" />
              <circle cx="64.8" cy="45.5" r="2.1" fill="#FFFFFF" />
              <circle cx="68.4" cy="49.5" r="0.9" fill="#9DE3EE" />
            </g>
          ) : (
            <g className={s.mascotEyes}>
              {/* 左眼 */}
              <ellipse cx="45.5" cy="47.5" rx="4.5" ry="5.1" fill="#17303A" />
              <circle cx="44" cy="45.3" r="1.9" fill="#FFFFFF" />
              <circle cx="47.2" cy="49.3" r="0.9" fill="#A6E4ED" />

              {/* 右眼 */}
              <ellipse cx="66.5" cy="47.5" rx="4.5" ry="5.1" fill="#17303A" />
              <circle cx="65" cy="45.3" r="1.9" fill="#FFFFFF" />
              <circle cx="68.2" cy="49.3" r="0.9" fill="#A6E4ED" />

              {/* todo 状态加一点期待闪光 */}
              {mood === "todo" && (
                <>
                  <path
                    d="M47 44 L48 45.8 L49.8 46.2 L48 46.8 L47 48.2 L46.2 46.8 L44.6 46.2 L46.2 45.8 Z"
                    fill="#FFEFA3"
                    opacity="0.85"
                  />
                  <path
                    d="M68 44 L68.8 45.4 L70.2 45.8 L68.8 46.3 L68 47.6 L67.3 46.3 L66 45.8 L67.3 45.4 Z"
                    fill="#FFEFA3"
                    opacity="0.85"
                  />
                </>
              )}
            </g>
          )}

          {/* 珊瑚橘小圆喙 */}
          {isHappy ? (
            <g>
              <path
                d="M48 52.5 C51.5 50 58.5 50 61.5 52.5 C61 55.5 58 56.8 54.5 57.2 C51 56.8 48.4 55.2 48 52.5 Z"
                fill={`url(#${beakGrad})`}
                stroke="#23414D"
                strokeWidth="2.1"
                strokeLinejoin="round"
              />
              {/* 开心张口小舌头 */}
              <path
                d="M50.5 56 C52 61.2 57.5 61.2 59 56 Z"
                fill="#E86557"
                stroke="#23414D"
                strokeWidth="1.9"
                strokeLinejoin="round"
              />
              <path
                d="M52.8 58.3 C54 57.2 55.6 57.2 56.8 58.3"
                stroke="#FFC3B8"
                strokeWidth="1.3"
                strokeLinecap="round"
              />
            </g>
          ) : isSurprised ? (
            <ellipse
              cx="55"
              cy="55.5"
              rx="4.6"
              ry="4.2"
              fill={`url(#${beakGrad})`}
              stroke="#23414D"
              strokeWidth="2.1"
            />
          ) : (
            <g>
              <path
                d="M48.5 53.5 C50 49.5 59.5 49.5 61 53.5 C61.2 57.5 57.2 60.2 53.5 59.8 C50.5 59.5 47.8 56.5 48.5 53.5 Z"
                fill={`url(#${beakGrad})`}
                stroke="#23414D"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M49.5 55 C52.8 56.7 57.5 56.4 60.2 54.6"
                stroke="#B94B1A"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <ellipse
                cx="53.4"
                cy="52.4"
                rx="2.3"
                ry="1.1"
                fill="#FFE6B3"
                opacity="0.72"
              />
            </g>
          )}

          {/* 前侧右翼（招手 / 挥翅 / 欢呼主角翼） */}
          <g className={s.mascotWingFront}>
            <path
              d="M78 69 C88 64 99 66 105 74 C106 78 101 82 95 82 C88 83 80 80 76 75"
              fill={`url(#${wingGrad})`}
              stroke="#23414D"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* 翅尖白色海鸥羽纹 */}
            <path
              d="M95 70 C99 71 102 74 102 76.5"
              stroke="#FFFFFF"
              strokeWidth="1.9"
              strokeLinecap="round"
              opacity="0.78"
            />
            <path
              d="M84 77 C89 79 95 79 99 77"
              stroke="#A9CBDA"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.72"
            />
          </g>

          {/* 暖沙帆布探险渔夫帽（绑定主题色帽带 + 金色指南针徽章） */}
          <g transform="translate(59 27) rotate(-11)">
            {/* 帽檐后影 */}
            <ellipse
              cx="0"
              cy="8"
              rx="32"
              ry="7.5"
              fill={`url(#${hatBrimGrad})`}
              stroke="#23414D"
              strokeWidth="2.5"
            />
            {/* 帽顶圆冠 */}
            <path
              d="M-21 5 C-20 -11 -11 -17 0 -17 C11 -17 20 -11 21 5 Z"
              fill={`url(#${hatGrad})`}
              stroke="#23414D"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
            {/* 顶冠阳光高光 */}
            <path
              d="M-12 -10 C-6 -14 2 -14 7 -11"
              stroke="#FFF8E8"
              strokeWidth="2.1"
              strokeLinecap="round"
              opacity="0.82"
            />
            {/* 帽带（跟随目的地强调色 Cobalt / Sand / Maple / Aurora 动态换肤） */}
            <path
              d="M-21.5 1.5 C-9 5 9 5 21.5 1.5 L21.8 6 C9 9.5 -9 9.5 -21.8 6 Z"
              fill="var(--accent-destination, #2f5a67)"
              stroke="#23414D"
              strokeWidth="1.9"
              strokeLinejoin="round"
            />
            {/* 帽檐前缘缝线 */}
            <path
              d="M-26 9.5 C-10 13.5 10 13.5 26 9.5"
              stroke="#A37738"
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeDasharray="3 2.5"
              opacity="0.7"
            />
            {/* 金色迷你指南针徽章 */}
            <g transform="translate(8 3.2)">
              <circle
                cx="0"
                cy="0"
                r="6.2"
                fill={`url(#${compassGrad})`}
                stroke="#23414D"
                strokeWidth="1.6"
              />
              <circle cx="0" cy="0" r="4.3" fill="#FFFDF5" stroke="#B67C23" strokeWidth="0.8" />
              {/* 红北针 + 深青南针 */}
              <polygon points="0,-3.5 1.4,0 -1.4,0" fill="#D64933" />
              <polygon points="0,3.5 1.4,0 -1.4,0" fill="#1E5F74" />
              <circle cx="0" cy="0" r="0.9" fill="#23414D" />
            </g>
          </g>
        </g>

        {/* 状态漂浮装饰 */}
        {isSleeping && (
          <g className={s.mascotZzz} fill="var(--accent-destination, #2f5a67)" fontWeight="800">
            <text x="90" y="34" fontSize="11" className={s.zzz1}>
              z
            </text>
            <text x="98" y="23" fontSize="13.5" className={s.zzz2}>
              Z
            </text>
          </g>
        )}

        {isHappy && (
          <g className={s.mascotSparkles}>
            {/* 左上金色小星 */}
            <path
              className={s.sparkleA}
              d="M17 26 L18.7 30.8 L23.5 32.5 L18.7 34.2 L17 39 L15.3 34.2 L10.5 32.5 L15.3 30.8 Z"
              fill="#F7C244"
              stroke="#23414D"
              strokeWidth="1.3"
              strokeLinejoin="round"
            />
            {/* 右上珊瑚小爱心 */}
            <path
              className={s.sparkleB}
              d="M101 25 C101 21.5 96.5 21 95.5 24 C94.5 21 90 21.5 90 25 C90 29 95.5 32 95.5 32 C95.5 32 101 29 101 25 Z"
              fill="#EF6F5B"
              stroke="#23414D"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
            {/* 小菱光 */}
            <path
              className={s.sparkleC}
              d="M106 47 L107.2 50 L110 51.2 L107.2 52.4 L106 55.2 L104.8 52.4 L102 51.2 L104.8 50 Z"
              fill="#60C5D2"
            />
          </g>
        )}
      </g>
    </svg>
  );
}
