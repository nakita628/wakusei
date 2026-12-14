import "@typespec/http";
import "@typespec/openapi";

using Http;
using OpenAPI;

@service(#{ title: "Todo API" })
namespace TodoApi;

// Issued by the server: a cuid2. Branded, so that no other string passes for one.
@extension("x-brand", "TodoId")
scalar todoId extends string;

/** A todo, as it travels. */
model Todo {
  id: todoId;

  title: string;
  completed: boolean;
  createdAt: utcDateTime;
  updatedAt: utcDateTime;
}

model CreateTodoRequest {
  @minLength(1)
  @maxLength(200)
  title: string;
}

/** A partial update: only the members that are present change. */
model UpdateTodoRequest {
  @minLength(1)
  @maxLength(200)
  title?: string;

  completed?: boolean;
}

@route("/todos")
@tag("todos")
interface Todos {
  /** Every todo, newest first. */
  @get list(): Todo[];

  /** One todo; 404 when there is none. */
  @get read(@path todoId: todoId): Todo;

  @post create(@body body: CreateTodoRequest): {
    @statusCode _: 201;
    @body todo: Todo;
  };

  /** 404 when there is none. */
  @patch(#{ implicitOptionality: false }) update(
    @path todoId: todoId,
    @body body: UpdateTodoRequest,
  ): Todo;

  /** 404 when there is none. */
  @delete remove(@path todoId: todoId): {
    @statusCode _: 204;
  };
}
