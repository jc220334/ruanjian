import {
  aiCallableToolNames,
  buildAiToolJsonSchemas,
  type AiCallableToolName,
} from "@/ai";

const descriptions: Record<AiCallableToolName, string> = {
  search_transport: "查询火车、航班或自驾的Mock报价与耗时，只读。",
  quote_transport: "重新确认指定交通报价，只读。",
  search_hotels: "查询住宿价位和库存，只读。",
  get_weather: "查询目的地日期范围内的天气，只读。",
  check_attraction: "核对景点开放时间、闭馆日与参考票价，只读。",
  create_booking_draft: "创建未支付、未确认的订单草稿。",
  quote_ride: "查询网约车估价并校验载客容量，只读。",
  create_ride_order_draft: "创建未叫车、未支付的打车订单草稿。",
};

export type DeepSeekToolDefinition = {
  type: "function";
  function: {
    name: AiCallableToolName;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export function buildDeepSeekToolDefinitions(): DeepSeekToolDefinition[] {
  const schemas = buildAiToolJsonSchemas();

  return aiCallableToolNames.map((name) => ({
    type: "function" as const,
    function: {
      name,
      description: descriptions[name],
      parameters: schemas[name] as Record<string, unknown>,
    },
  }));
}
