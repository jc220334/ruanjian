export function SiteFooter({
  left = "漫游志 · 周末和朋友一起出发",
  right = "费用估算仅供出发前参考，不绑定支付",
}: {
  left?: string;
  right?: string;
}) {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <span className="site-footer-brand">{left}</span>
        <span>{right}</span>
      </div>
    </footer>
  );
}
