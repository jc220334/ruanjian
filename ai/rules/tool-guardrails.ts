import {
  AI_TOOL_INPUT_SCHEMAS,
  aiCallableToolNames,
  humanConfirmationOnlyActionNames,
  type AiCallableToolName,
  type RideComparisonOptionType,
} from "../schemas";

export type ToolCallValidationResult =
  | {
      allowed: true;
      toolName: AiCallableToolName;
      parsedArgs: unknown;
    }
  | {
      allowed: false;
      code: "USER_CONFIRMATION_REQUIRED" | "INVALID_REQUEST";
      reason: string;
    };

const AI_CALLABLE_SET = new Set<string>(aiCallableToolNames);
const HUMAN_ONLY_SET = new Set<string>(humanConfirmationOnlyActionNames);

/**
 * Enforces README Sec 10.2 tool separation:
 * - Blocks payment, refund, cancellation, ride order confirmation, and sensitive sharing
 *   from being invoked by model tool-calling output;
 * - Validates arguments for permitted read-only/draft tools against their Zod schemas.
 */
export function validateModelToolCall(params: {
  toolName: string;
  rawArgs: unknown;
}): ToolCallValidationResult {
  if (HUMAN_ONLY_SET.has(params.toolName)) {
    return {
      allowed: false,
      code: "USER_CONFIRMATION_REQUIRED",
      reason: `操作 ${params.toolName} 仅限用户前端明确确认后触发，禁止模型自动调用`,
    };
  }

  if (!AI_CALLABLE_SET.has(params.toolName)) {
    return {
      allowed: false,
      code: "INVALID_REQUEST",
      reason: `未授权的工具名称: ${params.toolName}`,
    };
  }

  const toolName = params.toolName as AiCallableToolName;
  const schema = AI_TOOL_INPUT_SCHEMAS[toolName];
  const parsed = schema.safeParse(params.rawArgs);
  if (!parsed.success) {
    return {
      allowed: false,
      code: "INVALID_REQUEST",
      reason: parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "args"}: ${issue.message}`)
        .join("; "),
    };
  }

  return {
    allowed: true,
    toolName,
    parsedArgs: parsed.data,
  };
}

export type RideCapacityCarInput = {
  vehicleType: string;
  maxPassengers: number;
  passengerIds: string[];
};

export type RideCapacityValidationResult = {
  valid: boolean;
  errors: string[];
};

/**
 * Enforces the 5-seat standard taxi hard cap (<= 4 passengers, never 4+1)
 * and verifies distinct passenger allocation across vehicles.
 */
export function validateRideCapacityAllocation(params: {
  passengerIds: string[];
  optionType: RideComparisonOptionType;
  cars: RideCapacityCarInput[];
}): RideCapacityValidationResult {
  const errors: string[] = [];

  for (const car of params.cars) {
    const isStandardFiveSeat = /五座|5座|普通|sedan/i.test(car.vehicleType);
    if (isStandardFiveSeat && car.maxPassengers > 4) {
      errors.push(
        `车型 "${car.vehicleType}" 为普通五座车，maxPassengers 必须 <= 4（不可安排 4+1 超载）`,
      );
    }
    const isSevenSeatMpv = /七座|7座|商务|mpv/i.test(car.vehicleType);
    if (isSevenSeatMpv && car.maxPassengers > 6) {
      errors.push(
        `车型 "${car.vehicleType}" 为七座商务车，maxPassengers 必须 <= 6（含司机不可超载）`,
      );
    }
    if (car.passengerIds.length > car.maxPassengers) {
      errors.push(
        `车型 "${car.vehicleType}" 分配了 ${car.passengerIds.length} 人，超过核载上限 ${car.maxPassengers} 人`,
      );
    }
  }

  if (params.optionType === "two_standard_cars" && params.cars.length < 2) {
    errors.push("two_standard_cars 方案必须包含至少两辆车的明确分组");
  }

  const seenPassengers = new Set<string>();
  for (const car of params.cars) {
    for (const pid of car.passengerIds) {
      if (seenPassengers.has(pid)) {
        errors.push(`成员 ${pid} 在同一打车方案中被重复分配到多辆车`);
      }
      seenPassengers.add(pid);
    }
  }

  if (
    params.optionType === "seven_seat" ||
    params.optionType === "two_standard_cars"
  ) {
    for (const expectedPid of params.passengerIds) {
      if (!seenPassengers.has(expectedPid)) {
        errors.push(`全员专车方案遗漏乘客 ${expectedPid}`);
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
