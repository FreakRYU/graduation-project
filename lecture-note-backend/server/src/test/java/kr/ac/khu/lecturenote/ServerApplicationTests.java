package kr.ac.khu.lecturenote;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.test.context.SpringBootTest;

/** 실제 PostgreSQL(+pgvector)이 필요하다. DB_URL 을 지정했을 때만 실행한다. */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "DB_URL", matches = ".+")
class ServerApplicationTests {

    @Test
    void contextLoads() {
    }
}
