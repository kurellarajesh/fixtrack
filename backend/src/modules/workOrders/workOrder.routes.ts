import { Router } from "express";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { assignSchema, commentSchema, createWorkOrderSchema, listWorkOrdersQuery, prioritySchema, transitionSchema, workOrderIdParams, type ListWorkOrdersQuery } from "./workOrder.schemas";
import { workOrderService } from "./workOrder.service";
import { workOrderWorkflow } from "./workOrder.workflow";

export function workOrderRoutes() {
  const router = Router();
  router.use(authenticate);

  router.post("/", validate({ body: createWorkOrderSchema }), async (req, res) => {
    res.status(201).json(await workOrderService.create(req.user!, req.body));
  });

  router.get("/", validate({ query: listWorkOrdersQuery }), async (req, res) => {
    res.json(await workOrderService.list(req.user!, req.query as unknown as ListWorkOrdersQuery));
  });

  router.get("/:id", validate({ params: workOrderIdParams }), async (req, res) => {
    res.json(await workOrderService.get(req.user!, Number(req.params.id)));
  });

  const idOf = (req: { params: Record<string, string | string[] | undefined> }) => Number(req.params.id);

  router.post("/:id/assign", validate({ params: workOrderIdParams, body: assignSchema }), async (req, res) => {
    res.json(await workOrderWorkflow.assign(req.user!, idOf(req), req.body.assigneeId));
  });

  router.get("/:id/suggestions", validate({ params: workOrderIdParams }), async (req, res) => {
    res.json(await workOrderWorkflow.suggestions(req.user!, idOf(req)));
  });

  router.post("/:id/auto-assign", validate({ params: workOrderIdParams }), async (req, res) => {
    res.json(await workOrderWorkflow.autoAssign(req.user!, idOf(req)));
  });

  router.post("/:id/transition", validate({ params: workOrderIdParams, body: transitionSchema }), async (req, res) => {
    res.json(await workOrderWorkflow.transition(req.user!, idOf(req), req.body.to, req.body.note));
  });

  router.post("/:id/comments", validate({ params: workOrderIdParams, body: commentSchema }), async (req, res) => {
    res.status(201).json(await workOrderWorkflow.comment(req.user!, idOf(req), req.body.message));
  });

  router.put("/:id/priority", validate({ params: workOrderIdParams, body: prioritySchema }), async (req, res) => {
    res.json(await workOrderWorkflow.changePriority(req.user!, idOf(req), req.body.priority));
  });

  return router;
}
