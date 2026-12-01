package kr.ac.khu.lecturenote.common;

import org.springframework.security.oauth2.jwt.Jwt;

/** JWT subject 는 users.id 이다. */
public final class CurrentUser {

    private CurrentUser() {
    }

    public static long id(Jwt jwt) {
        return Long.parseLong(jwt.getSubject());
    }
}
