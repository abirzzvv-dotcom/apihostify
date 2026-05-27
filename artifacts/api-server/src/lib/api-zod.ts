import * as zod from "zod";

export const HealthCheckResponse = zod.object({
  status: zod.string(),
});

export const LoginBody = zod.object({
  username: zod.string(),
  password: zod.string(),
});

export const LoginResponse = zod.object({
  token: zod.string(),
  user: zod.object({
    id: zod.string(),
    username: zod.string(),
    email: zod.string().nullish(),
    emailVerified: zod.boolean(),
    isAdmin: zod.boolean(),
    createdAt: zod.coerce.date(),
  }),
});

export const RegisterBody = zod.object({
  username: zod.string(),
  password: zod.string(),
  email: zod.string().optional(),
});

export const GetMeResponse = zod.object({
  id: zod.string(),
  username: zod.string(),
  email: zod.string().nullish(),
  emailVerified: zod.boolean(),
  isAdmin: zod.boolean(),
  createdAt: zod.coerce.date(),
});

export const GetApiKeysResponseItem = zod.object({
  id: zod.string(),
  name: zod.string(),
  keyPrefix: zod.string(),
  createdAt: zod.coerce.date(),
});
export const GetApiKeysResponse = zod.array(GetApiKeysResponseItem);

export const CreateApiKeyBody = zod.object({ name: zod.string() });

export const DeleteApiKeyParams = zod.object({ id: zod.coerce.string() });
export const DeleteApiKeyResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const GetProjectsResponseItem = zod.object({
  id: zod.string(),
  userId: zod.string(),
  name: zod.string(),
  description: zod.string().nullish(),
  runtime: zod.enum(["nodejs", "python"]),
  entryPoint: zod.string(),
  status: zod.enum(["stopped", "running", "error", "installing", "restarting", "deploying"]),
  port: zod.number().nullish(),
  memoryLimitMb: zod.number(),
  autoRestart: zod.boolean(),
  createdAt: zod.coerce.date(),
  updatedAt: zod.coerce.date(),
});
export const GetProjectsResponse = zod.array(GetProjectsResponseItem);

export const CreateProjectBody = zod.object({
  name: zod.string(),
  description: zod.string().optional(),
  runtime: zod.enum(["nodejs", "python"]),
  entryPoint: zod.string().optional(),
  memoryLimitMb: zod.number().optional(),
  autoRestart: zod.boolean().optional(),
});

export const GetProjectParams = zod.object({ id: zod.coerce.string() });
export const GetProjectResponse = zod.object({
  id: zod.string(),
  userId: zod.string(),
  name: zod.string(),
  description: zod.string().nullish(),
  runtime: zod.enum(["nodejs", "python"]),
  entryPoint: zod.string(),
  status: zod.enum(["stopped", "running", "error", "installing", "restarting", "deploying"]),
  port: zod.number().nullish(),
  memoryLimitMb: zod.number(),
  autoRestart: zod.boolean(),
  createdAt: zod.coerce.date(),
  updatedAt: zod.coerce.date(),
});

export const DeleteProjectParams = zod.object({ id: zod.coerce.string() });
export const DeleteProjectResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const StartProjectParams = zod.object({ id: zod.coerce.string() });
export const StartProjectResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const StopProjectParams = zod.object({ id: zod.coerce.string() });
export const StopProjectResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const RestartProjectParams = zod.object({ id: zod.coerce.string() });
export const RestartProjectResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const GetProjectLogsParams = zod.object({ id: zod.coerce.string() });
export const getProjectLogsQueryLimitDefault = 100;
export const GetProjectLogsQueryParams = zod.object({
  limit: zod.coerce.number().default(getProjectLogsQueryLimitDefault),
});
export const GetProjectLogsResponseItem = zod.object({
  id: zod.string(),
  projectId: zod.string(),
  level: zod.enum(["info", "warn", "error", "stdout", "stderr"]),
  message: zod.string(),
  timestamp: zod.coerce.date(),
});
export const GetProjectLogsResponse = zod.array(GetProjectLogsResponseItem);

export const ListProjectFilesParams = zod.object({ id: zod.coerce.string() });
export const listProjectFilesQueryPathDefault = `/`;
export const ListProjectFilesQueryParams = zod.object({
  path: zod.coerce.string().default(listProjectFilesQueryPathDefault),
});
export const ListProjectFilesResponseItem = zod.object({
  name: zod.string(),
  path: zod.string(),
  isDirectory: zod.boolean(),
  size: zod.number().nullish(),
  modifiedAt: zod.coerce.date().nullish(),
});
export const ListProjectFilesResponse = zod.array(ListProjectFilesResponseItem);

export const UploadProjectFileParams = zod.object({ id: zod.coerce.string() });
export const uploadProjectFileBodyEncodingDefault = `base64`;
export const UploadProjectFileBody = zod.object({
  path: zod.string(),
  content: zod.string().describe("Base64 encoded file content"),
  encoding: zod.string().default(uploadProjectFileBodyEncodingDefault),
});
export const UploadProjectFileResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const ReadProjectFileParams = zod.object({ id: zod.coerce.string() });
export const ReadProjectFileQueryParams = zod.object({ path: zod.coerce.string() });
export const ReadProjectFileResponse = zod.object({
  path: zod.string(),
  content: zod.string(),
  encoding: zod.string(),
});

export const WriteProjectFileParams = zod.object({ id: zod.coerce.string() });
export const WriteProjectFileBody = zod.object({
  path: zod.string(),
  content: zod.string(),
});
export const WriteProjectFileResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const GetProjectEnvParams = zod.object({ id: zod.coerce.string() });
export const GetProjectEnvResponse = zod.record(zod.string(), zod.string());

export const SetProjectEnvParams = zod.object({ id: zod.coerce.string() });
export const SetProjectEnvBody = zod.record(zod.string(), zod.string());
export const SetProjectEnvResponse = zod.object({
  success: zod.boolean(),
  message: zod.string().optional(),
});

export const GetStatsResponse = zod.object({
  cpu: zod.number().describe("CPU usage percentage (0-100)"),
  memoryUsed: zod.number().describe("Used memory in bytes"),
  memoryTotal: zod.number().describe("Total memory in bytes"),
  memoryPercent: zod.number().describe("Memory usage percentage (0-100)"),
  uptime: zod.number().describe("System uptime in seconds"),
  projectCount: zod.number(),
  runningCount: zod.number(),
});
