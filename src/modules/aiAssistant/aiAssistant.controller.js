import { chat } from "./aiAssistant.service.js";
import { sendSuccess } from "../../utils/response.js";

export async function chatHandler(req, res) {
  const data = await chat(req.body?.message);
  return sendSuccess(res, data);
}
