<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->replace(
            \Illuminate\Foundation\Http\Middleware\TrimStrings::class,
            \App\Http\Middleware\PreserveBlockTrimStrings::class
        );

        $middleware->replace(
            \Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull::class,
            \App\Http\Middleware\PreserveBlockEmptyStrings::class
        );
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $isPageModification = static function (
            \Illuminate\Http\Request $request
        ): bool {
            return (
                in_array($request->method(), ['PUT', 'DELETE'], true)
                && preg_match(
                    '~^pages/[^/]+$~D',
                    $request->path()
                ) === 1
            ) || (
                $request->method() === 'PATCH'
                && preg_match(
                    '~^pages/[^/]+/home$~D',
                    $request->path()
                ) === 1
            );
        };

        $exceptions->render(function (
            \Illuminate\Auth\AuthenticationException $e,
            \Illuminate\Http\Request $request
        ) use ($isPageModification) {
            if (!$isPageModification($request)) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => 'UNAUTHENTICATED',
                'message' => 'Authentication is required.',
            ], 401);
        });

        $exceptions->render(function (
            \Illuminate\Validation\ValidationException $e,
            \Illuminate\Http\Request $request
        ) use ($isPageModification) {
            if (!$isPageModification($request)) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => 'VALIDATION_ERROR',
                'message' => 'Please check the input.',
                'errors' => $e->errors(),
            ], 422);
        });

        $exceptions->render(function (
            \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $e,
            \Illuminate\Http\Request $request
        ) use ($isPageModification) {
            if (!$isPageModification($request)) {
                return null;
            }

            $status = $e->getStatusCode();

            $error = match ($status) {
                401 => ['UNAUTHENTICATED', 'Authentication is required.'],
                403 => ['FORBIDDEN', 'Access is forbidden.'],
                404 => ['NOT_FOUND', 'The resource was not found.'],
                419 => ['CSRF_TOKEN_MISMATCH', 'The session has expired.'],
                500 => ['INTERNAL_SERVER_ERROR', 'An internal error occurred.'],
                default => null,
            };

            if ($error === null) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => $error[0],
                'message' => $error[1],
            ], $status, $e->getHeaders());
        });

        $exceptions->render(function (
            \Throwable $e,
            \Illuminate\Http\Request $request
        ) use ($isPageModification) {
            if (
                !$isPageModification($request)
                || $e instanceof \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface
                || $e instanceof \Illuminate\Http\Exceptions\HttpResponseException
                || $e instanceof \Illuminate\Validation\ValidationException
                || $e instanceof \Illuminate\Auth\AuthenticationException
            ) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => 'INTERNAL_SERVER_ERROR',
                'message' => 'An internal error occurred.',
            ], 500);
        });
    })->create();
