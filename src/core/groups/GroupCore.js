export const GROUP_ERROR_CODES = Object.freeze({
  INVALID_ID: 'GROUP-001',
  INVALID_GROUP: 'GROUP-002',
  DUPLICATE_ID: 'GROUP-003',
  GROUP_NOT_FOUND: 'GROUP-004',
  INVALID_PARENT: 'GROUP-005',
  HIERARCHY_CYCLE: 'GROUP-006',
  ATTACH_FAILED: 'GROUP-007',
  DETACH_FAILED: 'GROUP-008',
  REGISTRATION_MISMATCH: 'GROUP-009'
});

/**
 * Registry and safe scene-graph operations for THREE.Group instances.
 *
 * Ownership rule: this core never constructs, updates, or disposes groups.
 * Character Runtime, World, Ship, and other domain systems remain responsible
 * for the lifecycle of the objects they create. Group Core only tracks
 * references and performs explicitly requested hierarchy operations.
 */
export function createGroupCore({
  onDiagnostic = () => {},
  isGroup = value => value?.isGroup === true
} = {}) {
  if (typeof onDiagnostic !== 'function' || typeof isGroup !== 'function') {
    throw new TypeError('Group Core exige callbacks válidos para diagnóstico e validação.');
  }

  const registry = new Map();
  const diagnostics = [];

  function report(code, message, details = {}) {
    const diagnostic = Object.freeze({
      code,
      core: 'GroupCore',
      severity: 'error',
      message,
      ...details
    });
    diagnostics.push(diagnostic);
    onDiagnostic(diagnostic);
    return { ok: false, code, diagnostic };
  }

  function register(id, group, { owner = 'unspecified' } = {}) {
    if (typeof id !== 'string' || !id.trim()) {
      return report(GROUP_ERROR_CODES.INVALID_ID, 'O identificador do grupo é inválido.', {
        operation: 'register'
      });
    }
    if (!isGroup(group)) {
      return report(GROUP_ERROR_CODES.INVALID_GROUP, 'A referência não é um THREE.Group válido.', {
        operation: 'register',
        groupId: id
      });
    }

    const key = id.trim();
    const existing = registry.get(key);
    if (existing) {
      if (existing.group === group) {
        return { ok: true, registered: false, id: key, group, owner: existing.owner };
      }
      return report(GROUP_ERROR_CODES.DUPLICATE_ID, 'O identificador já pertence a outro grupo.', {
        operation: 'register',
        groupId: key,
        owner
      });
    }

    registry.set(key, { group, owner: String(owner || 'unspecified') });
    return { ok: true, registered: true, id: key, group, owner: String(owner || 'unspecified') };
  }

  function resolve(id) {
    if (typeof id !== 'string') return null;
    return registry.get(id)?.group ?? null;
  }

  function requireGroup(id) {
    const group = resolve(id);
    if (group) return { ok: true, id, group };
    return report(GROUP_ERROR_CODES.GROUP_NOT_FOUND, 'O grupo solicitado não está registrado ou ainda não está disponível.', {
      operation: 'require',
      groupId: String(id ?? '')
    });
  }

  function attach(id, parent, { preserveWorldTransform = true } = {}) {
    const result = requireGroup(id);
    if (!result.ok) return result;
    const { group } = result;

    if (!parent || parent.isObject3D !== true ||
        (typeof parent.add !== 'function' && typeof parent.attach !== 'function')) {
      return report(GROUP_ERROR_CODES.INVALID_PARENT, 'O destino precisa ser um Object3D compatível com Three.js.', {
        operation: 'attach',
        groupId: id
      });
    }

    // Prevent adding an ancestor below one of its own descendants.
    for (let cursor = parent; cursor; cursor = cursor.parent) {
      if (cursor === group) {
        return report(GROUP_ERROR_CODES.HIERARCHY_CYCLE, 'A operação criaria um ciclo na hierarquia 3D.', {
          operation: 'attach',
          groupId: id
        });
      }
    }

    if (group.parent === parent) {
      return { ok: true, attached: false, alreadyAttached: true, id, group, parent };
    }

    try {
      if (preserveWorldTransform && typeof parent.attach === 'function') {
        parent.attach(group);
      } else if (typeof parent.add === 'function') {
        parent.add(group);
      } else {
        return report(GROUP_ERROR_CODES.INVALID_PARENT, 'O destino não oferece uma operação de inclusão compatível.', {
          operation: 'attach',
          groupId: id
        });
      }
      return { ok: true, attached: true, id, group, parent };
    } catch (error) {
      return report(GROUP_ERROR_CODES.ATTACH_FAILED, 'Não foi possível anexar o grupo ao destino.', {
        operation: 'attach',
        groupId: id,
        cause: error?.message || String(error)
      });
    }
  }

  function detach(id) {
    const result = requireGroup(id);
    if (!result.ok) return result;
    const { group } = result;
    const parent = group.parent;
    if (!parent) return { ok: true, detached: false, alreadyDetached: true, id, group };

    try {
      if (typeof parent.remove !== 'function') {
        return report(GROUP_ERROR_CODES.DETACH_FAILED, 'O pai do grupo não oferece remove().', {
          operation: 'detach',
          groupId: id
        });
      }
      parent.remove(group);
      return { ok: true, detached: true, id, group, parent };
    } catch (error) {
      return report(GROUP_ERROR_CODES.DETACH_FAILED, 'Não foi possível remover o grupo de seu pai.', {
        operation: 'detach',
        groupId: id,
        cause: error?.message || String(error)
      });
    }
  }

  function unregister(id, { expectedGroup } = {}) {
    if (typeof id !== 'string' || !registry.has(id)) {
      return report(GROUP_ERROR_CODES.GROUP_NOT_FOUND, 'Não existe registro para o grupo solicitado.', {
        operation: 'unregister',
        groupId: String(id ?? '')
      });
    }
    const entry = registry.get(id);
    if (expectedGroup && entry.group !== expectedGroup) {
      return report(GROUP_ERROR_CODES.REGISTRATION_MISMATCH, 'A referência informada não corresponde ao grupo registrado.', {
        operation: 'unregister',
        groupId: id
      });
    }
    registry.delete(id);
    // Unregistering deliberately does not detach or dispose the object.
    return { ok: true, unregistered: true, id, group: entry.group };
  }

  function list() {
    return [...registry.entries()].map(([id, entry]) => ({
      id,
      owner: entry.owner,
      parented: Boolean(entry.group.parent),
      visible: entry.group.visible !== false
    }));
  }

  function getDiagnostics() {
    return diagnostics.slice();
  }

  function clearDiagnostics() {
    diagnostics.length = 0;
    return true;
  }

  return Object.freeze({
    register,
    resolve,
    require: requireGroup,
    attach,
    detach,
    unregister,
    list,
    getDiagnostics,
    clearDiagnostics,
    get size() { return registry.size; }
  });
}
