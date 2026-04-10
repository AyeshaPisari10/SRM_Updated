"""
Evaluate numeric formulas from config using a restricted AST (no calls except whitelisted).
"""

from __future__ import annotations

import ast
import math
import operator as op
from typing import Any, Callable, Mapping

_ALLOWED_BINOPS: dict[type[ast.AST], Callable[[Any, Any], Any]] = {
    ast.Add: op.add,
    ast.Sub: op.sub,
    ast.Mult: op.mul,
    ast.Div: op.truediv,
    ast.Pow: op.pow,
    ast.Mod: op.mod,
}

_ALLOWED_UNARY: dict[type[ast.AST], Callable[[Any], Any]] = {
    ast.UAdd: op.pos,
    ast.USub: op.neg,
}

_ALLOWED_FUNCS: dict[str, Callable[..., Any]] = {
    "min": min,
    "max": max,
    "abs": abs,
    "round": round,
    "sqrt": math.sqrt,
}


class SafeEvalError(ValueError):
    pass


def _eval_node(node: ast.AST, ctx: Mapping[str, float]) -> Any:
    if isinstance(node, ast.Expression):
        return _eval_node(node.body, ctx)
    if isinstance(node, ast.Constant):
        if isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        raise SafeEvalError(f"Disallowed constant: {node.value!r}")
    if isinstance(node, ast.Name):
        if node.id not in ctx:
            raise SafeEvalError(f"Unknown variable: {node.id}")
        return float(ctx[node.id])
    if isinstance(node, ast.UnaryOp) and type(node.op) in _ALLOWED_UNARY:
        return _ALLOWED_UNARY[type(node.op)](_eval_node(node.operand, ctx))
    if isinstance(node, ast.BinOp) and type(node.op) in _ALLOWED_BINOPS:
        return _ALLOWED_BINOPS[type(node.op)](
            _eval_node(node.left, ctx),
            _eval_node(node.right, ctx),
        )
    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name):
            raise SafeEvalError("Only simple function names are allowed")
        fn = node.func.id
        if fn not in _ALLOWED_FUNCS:
            raise SafeEvalError(f"Function not allowed: {fn}")
        args = [_eval_node(a, ctx) for a in node.args]
        if node.keywords:
            raise SafeEvalError("Keyword arguments are not allowed")
        return float(_ALLOWED_FUNCS[fn](*args))
    raise SafeEvalError(f"Unsupported syntax: {ast.dump(node)}")


def eval_expression(expression: str, variables: Mapping[str, Any]) -> float:
    """
    Evaluate ``expression`` using only ``variables`` keys as names.
    All results are coerced to float.
    """
    tree = ast.parse(expression, mode="eval")
    ctx = {k: float(v) for k, v in variables.items()}
    out = _eval_node(tree, ctx)
    return float(out)
