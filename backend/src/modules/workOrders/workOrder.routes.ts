import { Router } from "express";
import { authenticate } from "../../middleware/auth";
import { validate } from "../../middleware/validate";
import { createWorkOrderSchema, listWorkOrdersQuery, workOrderIdParams, type ListWorkOrdersQuery } from "./workOrder.schemas";
import { workOrderService } from "./workOrder.service";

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

  return router;
}
