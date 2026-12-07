// turndown-plugin-gfm 은 타입을 함께 주지 않는다
declare module "turndown-plugin-gfm" {
  import type TurndownService from "turndown";
  export const gfm: TurndownService.Plugin;
}
