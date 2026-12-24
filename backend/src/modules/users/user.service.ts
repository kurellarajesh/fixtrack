import { conflict, notFound } from "../../utils/errors";
import { logger } from "../../utils/logger";
import { refreshTokens } from "../auth/token.service";
import { userRepository } from "./user.repository";
import { toUserDto, type AuthUser, type Category, type Role, type UserDto } from "./user.types";

export const userService = {
  async updateProfile(userId: number, input: { firstName?: string; lastName?: string; phone?: string }): Promise<UserDto> {
    const user = await userRepository.update(userId, {
      ...(input.firstName !== undefined && { first_name: input.firstName }),
      ...(input.lastName !== undefined && { last_name: input.lastName }),
      ...(input.phone !== undefined && { phone: input.phone }),
    });
    return toUserDto(user);
  },

  /** Admin-only changes: role, specialty and activation. */
  async adminUpdate(actor: AuthUser, targetId: number, input: { role?: Role; specialty?: Category | null; isActive?: boolean }): Promise<UserDto> {
    const target = await userRepository.findById(targetId);
    if (!target) throw notFound("User not found.");

    const newRole = input.role ?? target.role;
    const newActive = input.isActive ?? Boolean(target.is_active);

    // Guard rails against locking everyone out of administration.
    if (target.id === actor.id && (newRole !== "ADMIN" || !newActive)) {
      throw conflict("You cannot remove your own admin access or deactivate yourself.");
    }
    const losingAdmin = target.role === "ADMIN" && Boolean(target.is_active) && (newRole !== "ADMIN" || !newActive);
    if (losingAdmin && (await userRepository.countActiveAdmins()) <= 1) {
      throw conflict("Cannot demote or deactivate the last active administrator.");
    }

    // A specialty only makes sense for technicians, so it is cleared when someone stops being one.
    let specialty = input.specialty !== undefined ? input.specialty : target.specialty;
    if (newRole !== "TECHNICIAN") specialty = null;

    const updated = await userRepository.update(target.id, { role: newRole, specialty, is_active: newActive ? 1 : 0 });
    if (!newActive) await refreshTokens.revokeAllForUser(target.id); // a deactivated user is signed out everywhere
    logger.info({ actorId: actor.id, targetId, from: target.role, to: newRole, active: newActive }, "User changed by admin");
    return toUserDto(updated);
  },
};
