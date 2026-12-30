import Link from "next/link";
import { AuthPanel } from "@/components/auth/AuthModal";
import { SiteHeader } from "@/components/site-header";

export default function AuthPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <SiteHeader />
      <main className="mx-auto max-w-md px-4 py-12">
        <AuthPanel />
        <p className="mt-6 text-center text-xs text-slate-500">
          不想注册？你仍然可以直接{" "}
          <Link href="/" className="underline hover:text-slate-900">
            以游客身份体验或通过邀请链接加入旅行
          </Link>
        </p>
      </main>
    </div>
  );
}
