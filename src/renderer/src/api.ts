import type { Channel, ChannelInput, ChannelOutput, Failure } from "../../shared/ipc";

/** 主进程返回的业务失败（带错误码与参数），由界面翻译成人话。 */
export class ApiError extends Error {
  readonly failure: Failure;
  constructor(failure: Failure) {
    super(failure.error || failure.code || "error");
    this.failure = failure;
  }
}

type Args<C extends Channel> = ChannelInput<C> extends void ? [] : [ChannelInput<C>];

/** 调用主进程；成功返回数据，失败抛 ApiError。 */
export async function call<C extends Channel>(channel: C, ...args: Args<C>): Promise<ChannelOutput<C>> {
  const result = await window.api.invoke(channel, ...(args as never));
  if (!result.ok) throw new ApiError(result);
  return result.data as ChannelOutput<C>;
}
