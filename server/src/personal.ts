// Tools that work on the user's own things, offered when a message is about
// them.
export interface Tool {
  declaration: { name: string; description: string; parameters: object };
  run: (args: Record<string, unknown>) => Promise<object>;
}

export interface Personal {
  tools: Tool[];
  prompt: string;
  // Whether the first answer has to use one, so nothing is made up.
  force: boolean;
}
