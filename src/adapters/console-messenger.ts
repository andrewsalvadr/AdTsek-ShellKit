import type { Messenger } from './types.ts';

/** Prints messages in the terminal. The server uses it while n8n isn't set up, and so does the example. */
export function createConsoleMessenger(): Messenger {
  return {
    /** Shows the Slack text, because that is the part everyone reads. */
    async sendSale(message) {
      console.log(message.slack);
    },
  };
}
