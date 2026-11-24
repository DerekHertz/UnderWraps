import { Sprig } from "./decor";

/**
 * The occasion as a cobalt gift tag (cut point, punched hole): "Christmas 2026 · Friday, Dec 25 ·
 * 31 days". The sprig is part of the Christmas layer; the tag itself works for any occasion.
 */
export function EventBanner({ name, when }: { name: string; when: string }) {
  return (
    <span className="relative inline-flex min-h-[52px] items-center gap-2.5 rounded-r-[10px] bg-cobalt py-2 pr-[18px] pl-[30px] text-white [clip-path:polygon(16px_0,100%_0,100%_100%,16px_100%,0_50%)]">
      <span
        aria-hidden="true"
        className="absolute top-1/2 left-3.5 -mt-1 size-2 rounded-full bg-bg"
      />
      <Sprig className="-ml-1.5 w-[34px]" />
      <span className="flex flex-col leading-[1.25]">
        <b className="font-display text-lead leading-[1.2] font-normal">{name}</b>
        <span className="text-aside text-on-cobalt-2">{when}</span>
      </span>
    </span>
  );
}
