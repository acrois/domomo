import { rehype } from "rehype";
import type { HastNode } from "./ast.ts";

const processor = (fragment?: boolean) =>
  rehype().data("settings", { fragment: fragment ?? false, verbose: false });

export const htmlToAST = async (html: string, fragment?: boolean): Promise<HastNode> => {
  const proc = processor(fragment);
  const parsed = proc.parse(html);
  return await proc.run(parsed) as HastNode;
};

export const astToHTML = (ast: HastNode, fragment?: boolean): string => {
  return processor(fragment).stringify(ast as never);
};
