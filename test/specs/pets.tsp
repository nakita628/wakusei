import "@typespec/http";

using Http;

@service(#{ title: "Pets" })
namespace Pets;

model Pet {
  @minValue(1) id: int32;
  name: string;
  children?: Pet[];
}

// An error model: the 404 it answers is a typed error of the operation that returns it.
@error
model NotFound {
  @statusCode _: 404;
  message: string;
}

@route("/pets")
interface PetsApi {
  @get list(@query limit?: int32): Pet[];
  @get read(@path petId: int32): Pet | NotFound;
  @post create(@body body: Pet): {
    @statusCode _: 201;
    @body pet: Pet;
  };
}
