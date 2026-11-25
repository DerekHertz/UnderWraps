import type { ReactNode } from "react";
import { GiftStack } from "./GiftStack";

/** Text inputs on the welcome screens (sign-in, create family). */
export const FIELD = "min-h-12 w-full rounded-md border-2 border-line-2 bg-card px-3";

/**
 * The welcome screens' layout, from the join mockup (#1): the stack of gifts beside (laptop) or
 * above (phone) one paper card. Sign-in, create family and the invite pages share it.
 */
export function WelcomeLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto grid w-full flex-1 content-start justify-items-center gap-2 px-4 pt-3 pb-10 laptop:max-w-[1120px] laptop:grid-cols-[minmax(0,1fr)_460px] laptop:content-center laptop:items-center laptop:gap-[72px] laptop:px-12 laptop:pt-6 laptop:pb-12">
      <div className="grid h-[250px] w-full items-end justify-items-center overflow-x-clip laptop:h-[520px] laptop:overflow-x-visible">
        <GiftStack />
      </div>
      <section className="grid w-full max-w-[460px] gap-4 rounded-xl bg-card px-[22px] py-[26px] shadow-card laptop:p-9">
        {children}
      </section>
    </main>
  );
}
